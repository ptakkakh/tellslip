// The guard sheet for any token: its pool, the gates `arm` checks, and the
// wallets to watch, found in the pool's chain history with the shadow log's
// own rule (shadow/history.ts, shadow/watchlist.ts). The app shows it and the
// owner signs `arm` with exactly these accounts. On devnet the history is the
// chain alone; on mainnet the largest holders come from CoinGecko.
import { type Address, type Base64EncodedBytes, address, getBase64Encoder } from '@solana/kit';
import {
  CLASS_INSIDER,
  type Config,
  type PoolView,
  WSOL,
  ata,
  findWatchPda,
  guardLimits,
  mintRefusal,
  oneShotOk,
  quoteSide,
  readPool,
  reserves,
} from '@tellslip/sdk';

import { type Account, type Chain, tokenAccount } from './chain';
import type { PoolHistory } from './shadow/history';
import { selectWatchList } from './shadow/watchlist';

export type SheetWallet = { account: Address; owner: Address; class: number; source: string; balance: string; firstBuySecs?: number };

export type Sheet = {
  cluster: string;
  mint: Address;
  pool: Address;
  dexProgram: Address;
  watch: Address;
  lpMint: Address;
  quoteMint: Address;
  tokenProgram: Address;
  quoteTokenProgram: Address;
  ownerTokenAccount: Address;
  ownerQuoteAccount: Address;
  /** The largest amount `arm` takes today, in base units. */
  maxAmount: string;
  reserves: { base: string; quote: string };
  /** When the pool's first transaction landed, unix seconds. */
  createdAt: number;
  watched: SheetWallet[];
};

export type Refusal = { refused: string };

type HistoryInput = Parameters<import('./shadow/history').History['candidates']>[0];

export type SheetDeps = {
  chain: Chain;
  cluster: string;
  config: () => Promise<Config>;
  /** Pool accounts of a program that hold `mint` on either side. */
  pools: (program: Address, mint: Address) => Promise<{ address: Address; data: Uint8Array }[]>;
  candidates: (input: HistoryInput) => Promise<PoolHistory | null>;
  /** Creates the pool's Watch account; anyone may, the keeper pays. */
  initWatch: (pool: Address) => Promise<void>;
};

/** Byte offsets of the two mints in each pool layout (sdk/pools.ts). */
const MINT_OFFSETS: Record<string, number[]> = { cpmm: [168, 200], pumpswap: [43] };
const CPMM_SIZE = 637n;

const b64 = getBase64Encoder();

/** `pools` over JSON-RPC: one filtered getProgramAccounts per mint offset. */
export function programPools(chain: Chain, pumpswap: Address) {
  return async (program: Address, mint: Address) => {
    const offsets = program === pumpswap ? MINT_OFFSETS.pumpswap : MINT_OFFSETS.cpmm;
    const out = new Map<string, Uint8Array>();
    for (const offset of offsets) {
      const filters = [
        { memcmp: { offset: BigInt(offset), bytes: mint as never, encoding: 'base58' as const } },
        ...(program === pumpswap ? [] : [{ dataSize: CPMM_SIZE }]),
      ];
      const res = await chain.rpc.getProgramAccounts(program, { encoding: 'base64', commitment: 'confirmed', filters }).send();
      for (const r of res) out.set(r.pubkey, new Uint8Array(b64.encode((r.account.data as unknown as [Base64EncodedBytes, 'base64'])[0])));
    }
    return [...out].map(([a, data]) => ({ address: address(a), data }));
  };
}

const supply = (a: Account | undefined) => (a && a.data.length >= 44 ? new DataView(a.data.buffer, a.data.byteOffset).getBigUint64(36, true) : 0n);

type Found = { address: Address; pool: PoolView; dexProgram: Address; quoteIsA: boolean; base: bigint; quote: bigint };

/** Every allowed pool of `mint` priced in an allowed quote, the deepest first. */
async function poolsFor(d: SheetDeps, config: Config, mint: Address): Promise<Found[]> {
  const found: Omit<Found, 'base' | 'quote'>[] = [];
  for (const program of config.dexPrograms) {
    if (program === '11111111111111111111111111111111') continue;
    for (const p of await d.pools(program, mint)) {
      let pool: PoolView;
      try {
        pool = readPool(p.data);
      } catch {
        continue;
      }
      const side = quoteSide(pool, config.quoteMints);
      const base = side === 'a' ? pool.b : pool.a;
      if (side === null || base.mint !== mint) continue;
      found.push({ address: p.address, pool, dexProgram: program, quoteIsA: side === 'a' });
    }
  }
  const vaults = await d.chain.many(found.flatMap((f) => [f.pool.a.vault, f.pool.b.vault]));
  return found
    .map((f) => {
      const [bv, qv] = f.quoteIsA ? [f.pool.b.vault, f.pool.a.vault] : [f.pool.a.vault, f.pool.b.vault];
      const r = reserves(f.pool, f.quoteIsA, tokenAccount(vaults.get(bv))?.amount ?? 0n, tokenAccount(vaults.get(qv))?.amount ?? 0n);
      return { ...f, ...r };
    })
    .sort((a, b) => (a.quote === b.quote ? 0 : a.quote > b.quote ? -1 : 1));
}

/** The sheet for `owner` arming `mint`, or why it cannot be guarded. */
export async function sheet(d: SheetDeps, mint: Address, owner: Address): Promise<Sheet | Refusal> {
  const config = await d.config();
  if (config.paused) return { refused: 'New guards are paused' };
  const mintAcct = (await d.chain.many([mint])).get(mint);
  if (!mintAcct) return { refused: 'This token does not exist on this cluster' };
  const mintRefused = mintRefusal(mintAcct.owner, mintAcct.data);
  if (mintRefused) return { refused: mintRefused };

  const [best] = await poolsFor(d, config, mint);
  if (!best) return { refused: 'No pool we can guard trades this token' };
  const quoteSideView = best.quoteIsA ? best.pool.a : best.pool.b;
  const quoteMint = quoteSideView.mint;
  const qi = config.quoteMints.indexOf(quoteMint);
  const [watch] = await findWatchPda({ poolState: best.address }, { programAddress: d.chain.program });
  const extra = await d.chain.many([best.pool.lpMint, watch, quoteMint]);
  const limits = guardLimits({
    base: best.base,
    quote: best.quote,
    minPoolQuote: config.minPoolQuote[qi],
    maxGuardQuote: config.maxGuardQuote[qi],
    ownerReserveBps: config.ownerReserveBps,
    armedQuote: config.armedQuote[qi],
    globalCapQuote: config.globalCapQuote[qi],
    lpSupply: best.pool.lpSupply,
    lpMintSupply: supply(extra.get(best.pool.lpMint)),
    swapsEnabled: best.pool.swapsEnabled,
  });
  if ('refused' in limits) return limits;

  const tokenProgram = mintAcct.owner;
  const quoteTokenProgram = extra.get(quoteMint)?.owner ?? tokenProgram;
  const [baseVault, quoteVault] = best.quoteIsA ? [best.pool.b.vault, best.pool.a.vault] : [best.pool.a.vault, best.pool.b.vault];
  const history = await d.candidates({
    pool: best.address,
    mint,
    quoteMint,
    wsol: quoteMint === WSOL,
    baseVault,
    quoteVault,
    tokenProgram,
    topHolders: null,
  });
  if (!history) return { refused: 'This pool has no history to read yet' };
  // The owner is never watched: arm refuses it.
  const watched = selectWatchList(history.candidates.filter((c) => c.owner !== owner), history.openingPrice);
  if (!watched.length) return { refused: 'No insiders or early buyers to watch yet' };
  const insiders = watched.filter((w) => w.class === CLASS_INSIDER).reduce((s, w) => s + w.baseline, 0n);
  if (!oneShotOk(best.base, insiders)) return { refused: 'Its insiders hold enough to halve the price in one sale' };

  if (!extra.get(watch)) await d.initWatch(best.address);
  const byAccount = new Map(history.candidates.map((c) => [c.account, c]));
  return {
    cluster: d.cluster,
    mint,
    pool: best.address,
    dexProgram: best.dexProgram,
    watch,
    lpMint: best.pool.lpMint,
    quoteMint,
    tokenProgram,
    quoteTokenProgram,
    ownerTokenAccount: await ata(owner, mint, tokenProgram),
    ownerQuoteAccount: await ata(owner, quoteMint, quoteTokenProgram),
    maxAmount: limits.maxAmount.toString(),
    reserves: { base: best.base.toString(), quote: best.quote.toString() },
    createdAt: history.firstT,
    watched: watched.map((w) => ({
      account: address(w.account),
      owner: address(w.owner),
      class: w.class,
      source: w.source,
      balance: w.baseline.toString(),
      ...(byAccount.get(w.account)?.firstBuySecs !== undefined ? { firstBuySecs: byAccount.get(w.account)!.firstBuySecs } : {}),
    })),
  };
}

/** Keeps each mint's history for `ttlMs`: reading it takes dozens of calls. */
export function cachedCandidates(read: SheetDeps['candidates'], ttlMs = 10 * 60_000, now = Date.now) {
  const memo = new Map<string, { at: number; value: Promise<PoolHistory | null> }>();
  return (input: HistoryInput) => {
    const hit = memo.get(input.mint);
    if (hit && now() - hit.at < ttlMs) return hit.value;
    const value = read(input);
    memo.set(input.mint, { at: now(), value });
    value.catch(() => memo.delete(input.mint));
    return value;
  };
}
