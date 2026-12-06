// One pass over every guard: read, decide, send. Runs every few seconds.
import { type Address, type Instruction, type KeyPairSigner } from '@solana/kit';
import {
  type Config,
  type Guard,
  type PoolView,
  type Watch,
  DEX_PUMPSWAP,
  PUMPSWAP_GLOBAL_CONFIG,
  STATUS_TRIPPED,
  cpmmSellAccounts,
  findWatchPda,
  getExpireInstructionAsync,
  getObserveInstruction,
  pumpswapSellAccounts,
  readPool,
  readPumpGlobalConfig,
  reserves,
  sellInstruction,
  tripInstruction,
} from '@tellslip/sdk';

import { type Account, type Chain, decodeWatch, tokenAccount, watchedBalance } from './chain';
import { type Decision, type GuardState, decide } from './decide';
import { type KeeperEvent } from './hook';
import { type SendOptions, send } from './send';

export type Keeper = {
  chain: Chain;
  payer: KeyPairSigner;
  /** PumpSwap fee estimate; CPMM reads its fee from the pool's config. */
  pumpswapFeeBps: bigint;
  priority: SendOptions;
  report: (e: KeeperEvent) => Promise<void>;
  log: (line: Record<string, unknown>) => void;
};

/** State kept between ticks: which events were already reported. */
export type Memory = {
  tripped: Set<string>;
  failed: Set<string>;
  /** Sales sent and not yet seen landing, with the owner's quote balance before. */
  pending: Map<string, { guard: Guard; signature: string; quoteBefore: bigint; amount: bigint; sentAt: number }>;
};

export const newMemory = (): Memory => ({ tripped: new Set(), failed: new Set(), pending: new Map() });

type PoolInfo = { address: Address; watchAddress: Address; watch: Watch; pool: PoolView; reserves: { base: bigint; quote: bigint }; feeBps: bigint };

export type TickResult = { slot: bigint; guards: number; decisions: Record<string, number>; sent: number; errors: number };

async function loadPools(k: Keeper, poolAddresses: Address[], accounts: Map<string, Account>): Promise<Map<string, PoolInfo>> {
  const watches = new Map<string, { watchAddress: Address; watch: Watch; pool: PoolView }>();
  for (const p of poolAddresses) {
    const [watchAddress] = await findWatchPda({ poolState: p }, { programAddress: k.chain.program });
    const w = accounts.get(watchAddress);
    const pa = accounts.get(p);
    if (!w || !pa) continue;
    watches.set(p, { watchAddress, watch: decodeWatch(w.data), pool: readPool(pa.data) });
  }
  const extra = [...watches.values()].flatMap((x) => [x.watch.baseVault, x.watch.quoteVault, ...(x.pool.ammConfig ? [x.pool.ammConfig] : [])]);
  const more = await k.chain.many(extra);
  const out = new Map<string, PoolInfo>();
  for (const [p, x] of watches) {
    const base = tokenAccount(more.get(x.watch.baseVault))?.amount ?? 0n;
    const quote = tokenAccount(more.get(x.watch.quoteVault))?.amount ?? 0n;
    let feeBps = k.pumpswapFeeBps;
    if (x.pool.ammConfig) {
      const cfg = more.get(x.pool.ammConfig);
      // AmmConfig.trade_fee_rate, parts per million, at offset 12.
      feeBps = cfg && cfg.data.length >= 20 ? new DataView(cfg.data.buffer, cfg.data.byteOffset).getBigUint64(12, true) / 100n : 25n;
    }
    out.set(p, { address: p as Address, ...x, reserves: reserves(x.pool, x.watch.quoteIsToken0, base, quote), feeBps });
  }
  return out;
}

async function sellIx(k: Keeper, guardAddress: Address, guard: Guard, p: PoolInfo): Promise<Instruction> {
  const side = {
    guard: guardAddress,
    poolAddress: p.address,
    pool: p.pool,
    quoteIsA: p.watch.quoteIsToken0,
    ownerTokenAccount: guard.ownerTokenAccount,
    ownerQuoteAccount: guard.ownerQuoteAccount,
  };
  let dexAccounts;
  if (p.watch.dexKind === DEX_PUMPSWAP) {
    const got = await k.chain.many([PUMPSWAP_GLOBAL_CONFIG, p.pool.a.mint, p.pool.b.mint]);
    const cfg = got.get(PUMPSWAP_GLOBAL_CONFIG);
    const baseMint = got.get(p.pool.a.mint);
    const quoteMint = got.get(p.pool.b.mint);
    if (!cfg || !baseMint || !quoteMint) throw new Error('PumpSwap accounts missing');
    dexAccounts = await pumpswapSellAccounts(side, readPumpGlobalConfig(cfg.data), { base: baseMint.owner, quote: quoteMint.owner });
  } else {
    dexAccounts = await cpmmSellAccounts(p.watch.dexProgram, side);
  }
  return sellInstruction({ seller: k.payer, guardAddress, guard, watchAddress: p.watchAddress, dexProgram: p.watch.dexProgram, dexAccounts });
}

const isFloorError = (e: unknown) => /BelowFloor|ExceededSlippage|0x177e|SaleIncomplete/i.test(String(e));

export async function tick(k: Keeper, mem: Memory): Promise<TickResult> {
  const [config, guards, slot] = await Promise.all([k.chain.config(), k.chain.guards(), k.chain.slot()]);
  const now = await k.chain.now(slot);
  const live = new Set(guards.map((g) => g.address as string));
  const result: TickResult = { slot, guards: guards.length, decisions: {}, sent: 0, errors: 0 };

  const poolAddresses = [...new Set(guards.map((g) => g.guard.pool))];
  const watchAddresses = await Promise.all(poolAddresses.map(async (p) => (await findWatchPda({ poolState: p }, { programAddress: k.chain.program }))[0]));
  const pendingQuotes = [...mem.pending.values()].map((s) => s.guard.ownerQuoteAccount);
  const accounts = await k.chain.many([
    ...poolAddresses,
    ...watchAddresses,
    ...guards.flatMap((g) => [...g.guard.watched.map((w) => w.account), g.guard.ownerTokenAccount, g.guard.ownerQuoteAccount]),
    ...pendingQuotes,
  ]);
  const pools = await loadPools(k, poolAddresses, accounts);

  // Sales that landed: the guard closed.
  for (const [addr, s] of mem.pending) {
    if (live.has(addr)) {
      // Not landed within a minute: dropped, so decide again.
      if (Date.now() - s.sentAt > 60_000) mem.pending.delete(addr);
      continue;
    }
    const after = tokenAccount(accounts.get(s.guard.ownerQuoteAccount))?.amount ?? s.quoteBefore;
    await k.report({ type: 'sold', owner: s.guard.owner, mint: s.guard.mint, amount: s.amount.toString(), proceeds: (after - s.quoteBefore).toString(), signature: s.signature, at: new Date().toISOString() }).catch(() => {});
    k.log({ event: 'sold', guard: addr, signature: s.signature });
    mem.pending.delete(addr);
    mem.tripped.delete(addr);
    mem.failed.delete(addr);
  }

  const observe = new Set<string>();
  const work: { addr: Address; guard: Guard; p: PoolInfo; d: Decision }[] = [];
  for (const { address: addr, guard } of guards) {
    const p = pools.get(guard.pool);
    if (!p) continue;
    if (guard.status === STATUS_TRIPPED && !mem.tripped.has(addr)) {
      mem.tripped.add(addr);
      await k.report({ type: 'tripped', owner: guard.owner, mint: guard.mint, at: new Date().toISOString() }).catch(() => {});
    }
    const state: GuardState = {
      guardAddress: addr,
      guard,
      balances: guard.watched.map((w) => watchedBalance(accounts.get(w.account), guard.mint)),
      lpNow: p.pool.lpSupply,
      ownerTokenAccount: tokenAccount(accounts.get(guard.ownerTokenAccount)),
      checkpoints: p.watch.checkpoints,
      checkpointCount: p.watch.count,
      reserves: p.reserves,
      feeBps: p.feeBps,
    };
    const d = mem.pending.has(addr) ? ({ kind: 'none', reason: 'sale pending' } as Decision) : decide(state, config, slot, now, k.payer.address);
    result.decisions[d.kind] = (result.decisions[d.kind] ?? 0) + 1;
    if (d.kind === 'observe') observe.add(guard.pool);
    if (d.kind !== 'none' && d.kind !== 'observe') work.push({ addr, guard, p, d });
  }

  const attempt = async (what: Record<string, unknown>, ixs: Instruction[], units: number) => {
    try {
      const signature = await send(k.chain, k.payer, ixs, { ...k.priority, units });
      result.sent += 1;
      k.log({ ...what, signature });
      return signature;
    } catch (e) {
      result.errors += 1;
      k.log({ ...what, error: String(e).slice(0, 500) });
      throw e;
    }
  };

  for (const pool of observe) {
    const p = pools.get(pool)!;
    const ix = getObserveInstruction({ watch: p.watchAddress, poolState: p.address, baseVault: p.watch.baseVault, quoteVault: p.watch.quoteVault }, { programAddress: k.chain.program });
    await attempt({ event: 'observe', pool }, [ix], 60_000).catch(() => {});
  }

  for (const { addr, guard, p, d } of work) {
    if (d.kind === 'trip') {
      await attempt({ event: 'trip', guard: addr, reason: d.reason }, [await tripInstruction({ guardAddress: addr, guard })], 120_000).catch(() => {});
    } else if (d.kind === 'expire') {
      const ix = await getExpireInstructionAsync({ guard: addr, owner: guard.owner }, { programAddress: k.chain.program });
      await attempt({ event: 'expire', guard: addr }, [ix], 60_000).catch(() => {});
    } else if (d.kind === 'sell') {
      const quoteBefore = tokenAccount(accounts.get(guard.ownerQuoteAccount))?.amount ?? 0n;
      try {
        const signature = await attempt({ event: 'sell', guard: addr, amount: d.amount.toString(), floor: d.floor.toString(), expected: d.expected.toString() }, [await sellIx(k, addr, guard, p)], 400_000);
        mem.pending.set(addr, { guard, signature, quoteBefore, amount: d.amount, sentAt: Date.now() });
      } catch (e) {
        if (isFloorError(e) && !mem.failed.has(addr)) {
          mem.failed.add(addr);
          await k.report({ type: 'failed', owner: guard.owner, mint: guard.mint, at: new Date().toISOString() }).catch(() => {});
        }
      }
    }
  }
  for (const addr of mem.tripped) if (!live.has(addr)) mem.tripped.delete(addr);
  return result;
}

export type { Config };
