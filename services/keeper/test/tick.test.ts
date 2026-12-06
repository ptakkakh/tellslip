// tick() orchestration over a fake chain, with decide() and send() replaced:
// what it reads, what it sends for each decision, and what it reports.
import { readFileSync } from 'node:fs';

import { type Address, generateKeyPairSigner, getAddressEncoder } from '@solana/kit';
import { DEX_PUMPSWAP, DEX_RAYDIUM_CPMM, PUMPSWAP, PUMPSWAP_GLOBAL_CONFIG, RAYDIUM_CPMM, STATUS_TRIPPED, WSOL, findWatchPda, getWatchEncoder } from '@tellslip/sdk';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { repoRoot } from './repo';

import type { Decision, GuardState } from '../src/decide';
import { FakeChain } from './fake-chain';

const decide = vi.fn<(g: GuardState) => Decision>();
const send = vi.fn<(chain: unknown, payer: unknown, ixs: unknown[], o: { units: number }) => Promise<string>>();
vi.mock('../src/decide', () => ({ decide: (g: GuardState) => decide(g) }));
vi.mock('../src/send', () => ({ send: (...a: Parameters<typeof send>) => send(...a) }));

const { tick, newMemory } = await import('../src/tick');

const enc = getAddressEncoder();
const fresh = async () => (await generateKeyPairSigner()).address;
const root = repoRoot();
let POOL: Address, POOL2: Address, MINT: Address, BV: Address, QV: Address, LP: Address, W1: Address, OWNER: Address, OT: Address, OQ: Address, G1: Address, G2: Address;
let keeper: Awaited<ReturnType<typeof generateKeyPairSigner>>;

beforeAll(async () => {
  [POOL, POOL2, MINT, BV, QV, LP, W1, OWNER, OT, OQ, G1, G2] = await Promise.all(Array.from({ length: 12 }, fresh));
  keeper = await generateKeyPairSigner();
});
beforeEach(() => {
  decide.mockReset();
  send.mockReset();
  send.mockResolvedValue('sig');
});
afterEach(() => vi.useRealTimers());

function pumpPool() {
  const d = new Uint8Array(261);
  d.set([241, 154, 109, 4, 17, 177, 109, 188], 0);
  d.set(enc.encode(MINT), 43);
  d.set(enc.encode(WSOL), 75);
  d.set(enc.encode(LP), 107);
  d.set(enc.encode(BV), 139);
  d.set(enc.encode(QV), 171);
  return d;
}

const watchData = (pool: Address, kind: number, dexProgram: Address) =>
  new Uint8Array(
    getWatchEncoder().encode({
      pool,
      dexProgram,
      dexKind: kind,
      baseMint: MINT,
      quoteMint: WSOL,
      quoteIndex: 1,
      baseVault: BV,
      quoteVault: QV,
      quoteIsToken0: false,
      head: 0,
      count: 0,
      checkpoints: Array.from({ length: 32 }, () => ({ slot: 0n, base: 0n, quote: 0n })),
      bump: 255,
    } as never),
  );

const guard = (over: object = {}) =>
  ({ owner: OWNER, mint: MINT, pool: POOL, ownerTokenAccount: OT, ownerQuoteAccount: OQ, watched: [{ account: W1 }], status: 0, ...over }) as never;

async function world(guards: { address: Address; guard: never }[], opts: { cpmm?: boolean; ammConfig?: 'full' | 'short' | 'none' } = {}) {
  const f = new FakeChain();
  const reports: { type: string }[] = [];
  const logs: Record<string, unknown>[] = [];
  const program = f.program;
  for (const pool of [POOL, POOL2]) {
    const [watch] = await findWatchPda({ poolState: pool }, { programAddress: program });
    if (opts.cpmm) {
      const cpmm = new Uint8Array(readFileSync(new URL('packages/sdk/test/fixtures/cpmm_pool_localnet.bin', root)));
      f.accounts.set(pool, { address: pool, owner: RAYDIUM_CPMM.devnet, data: cpmm, lamports: 1n });
      f.accounts.set(watch, { address: watch, owner: program, data: watchData(pool, DEX_RAYDIUM_CPMM, RAYDIUM_CPMM.devnet), lamports: 1n });
    } else {
      f.accounts.set(pool, { address: pool, owner: PUMPSWAP, data: pumpPool(), lamports: 1n });
      f.accounts.set(watch, { address: watch, owner: program, data: watchData(pool, DEX_PUMPSWAP, PUMPSWAP), lamports: 1n });
    }
  }
  if (opts.cpmm && opts.ammConfig !== 'none') {
    const cfg = new Uint8Array(opts.ammConfig === 'short' ? 10 : 236);
    if (cfg.length >= 20) new DataView(cfg.buffer).setBigUint64(12, 3000n, true);
    const amm = '5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy' as Address;
    f.accounts.set(amm, { address: amm, owner: RAYDIUM_CPMM.devnet, data: cfg, lamports: 1n });
  }
  f.token(BV, MINT, POOL, 1_000_000n);
  f.token(QV, WSOL, POOL, 5_000_000n);
  f.token(OQ, WSOL, OWNER, 100n);
  const live = [...guards];
  Object.assign(f, {
    config: async () => ({ keepers: [] }),
    guards: async () => live,
    now: async () => 1_765_000_000n,
  });
  const k = {
    chain: f.asChain(),
    payer: keeper,
    pumpswapFeeBps: 100n,
    priority: { units: 0, microLamports: 1n },
    report: async (e: { type: string }) => void reports.push(e),
    log: (l: Record<string, unknown>) => void logs.push(l),
  };
  return { f, k, reports, logs, live };
}

const globalConfig = (f: FakeChain) => {
  const bytes = new Uint8Array(readFileSync(new URL('programs/tellslip/tests/fixtures/pump_global_config.bin', root)));
  f.accounts.set(PUMPSWAP_GLOBAL_CONFIG, { address: PUMPSWAP_GLOBAL_CONFIG, owner: PUMPSWAP, data: bytes, lamports: 1n });
  for (const m of [MINT, WSOL]) f.accounts.set(m, { address: m, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' as Address, data: new Uint8Array(82), lamports: 1n });
};

describe('tick', () => {
  it('sells into PumpSwap, then reports the sale with the owner\'s quote gain', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    globalConfig(w.f);
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    const mem = newMemory();
    const r = await tick(w.k, mem);
    expect(r).toMatchObject({ slot: 1000n, guards: 1, decisions: { sell: 1 }, sent: 1, errors: 0 });
    expect(send.mock.calls[0][3]).toMatchObject({ units: 400_000, microLamports: 1n });
    expect(mem.pending.get(G1)).toMatchObject({ signature: 'sig', quoteBefore: 100n, amount: 10n });
    expect(w.logs).toContainEqual({ event: 'sell', guard: G1, amount: '10', floor: '9', expected: '11', signature: 'sig' });

    // A pending sale is not decided again.
    const again = await tick(w.k, mem);
    expect(again.decisions).toEqual({ none: 1 });
    expect(decide).toHaveBeenCalledTimes(1);

    // The guard closed and the owner gained 900.
    w.live.length = 0;
    w.f.token(OQ, WSOL, OWNER, 1_000n);
    await tick(w.k, mem);
    expect(w.reports).toEqual([expect.objectContaining({ type: 'sold', owner: OWNER, mint: MINT, amount: '10', proceeds: '900', signature: 'sig' })]);
    expect(mem.pending.size).toBe(0);
    expect(w.logs).toContainEqual({ event: 'sold', guard: G1, signature: 'sig' });
  });

  it('reports proceeds of 0 when the owner\'s quote account cannot be read', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    globalConfig(w.f);
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    const mem = newMemory();
    await tick(w.k, mem);
    w.live.length = 0;
    w.f.accounts.delete(OQ);
    await tick(w.k, mem);
    expect(w.reports[0]).toMatchObject({ proceeds: '0' });
  });

  it('drops a sale that has not landed after a minute', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    globalConfig(w.f);
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    const mem = newMemory();
    await tick(w.k, mem);
    mem.pending.get(G1)!.sentAt = Date.now() - 60_001;
    await tick(w.k, mem);
    expect(decide).toHaveBeenCalledTimes(2);
    mem.pending.get(G1)!.sentAt = Date.now() - 59_000;
    await tick(w.k, mem);
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it('does not send a PumpSwap sale without the pool program\'s accounts', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    const r = await tick(w.k, newMemory());
    expect(send).not.toHaveBeenCalled();
    expect(r.sent).toBe(0);
    expect(w.reports).toEqual([]);
  });

  it('reports a sale below the floor once, and other failures never', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    globalConfig(w.f);
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    send.mockRejectedValue(new Error('custom program error: BelowFloor'));
    const mem = newMemory();
    const r = await tick(w.k, mem);
    expect(r.errors).toBe(1);
    await tick(w.k, mem);
    expect(w.reports.map((e) => e.type)).toEqual(['failed']);
    expect(w.logs).toContainEqual({ event: 'sell', guard: G1, amount: '10', floor: '9', expected: '11', error: 'Error: custom program error: BelowFloor' });

    const other = await world([{ address: G2, guard: guard() }]);
    globalConfig(other.f);
    send.mockRejectedValue(new Error('blockhash not found'));
    await tick(other.k, newMemory());
    expect(other.reports).toEqual([]);
  });

  it.each([
    ['ExceededSlippage'],
    ['custom program error: 0x177e'],
    ['SaleIncomplete'],
  ])('treats %s as a floor failure', async (msg) => {
    const w = await world([{ address: G1, guard: guard() }]);
    globalConfig(w.f);
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    send.mockRejectedValue(new Error(msg));
    await tick(w.k, newMemory());
    expect(w.reports.map((e) => e.type)).toEqual(['failed']);
  });

  it('sends trips and expiries with their compute limits, and keeps going when one fails', async () => {
    const w = await world([
      { address: G1, guard: guard() },
      { address: G2, guard: guard({ pool: POOL2 }) },
    ]);
    decide.mockReturnValueOnce({ kind: 'trip', reason: 'start' }).mockReturnValueOnce({ kind: 'expire' });
    send.mockRejectedValueOnce(new Error('trip failed'));
    const r = await tick(w.k, newMemory());
    expect(send.mock.calls.map((c) => c[3].units)).toEqual([120_000, 60_000]);
    expect(r).toMatchObject({ decisions: { trip: 1, expire: 1 }, sent: 1, errors: 1 });
    expect(w.logs).toContainEqual({ event: 'trip', guard: G1, reason: 'start', error: 'Error: trip failed' });
    expect(w.logs).toContainEqual({ event: 'expire', guard: G2, signature: 'sig' });
  });

  it('observes each pool once however many guards ask, and survives a failed observe', async () => {
    const w = await world([
      { address: G1, guard: guard() },
      { address: G2, guard: guard() },
    ]);
    decide.mockReturnValue({ kind: 'observe', reason: 'checkpoints' });
    send.mockRejectedValueOnce(new Error('observe failed'));
    const r = await tick(w.k, newMemory());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][3].units).toBe(60_000);
    expect(r).toMatchObject({ decisions: { observe: 2 }, sent: 0, errors: 1 });
  });

  it('reports a trip once and forgets it when the guard closes', async () => {
    const w = await world([{ address: G1, guard: guard({ status: STATUS_TRIPPED }) }]);
    decide.mockReturnValue({ kind: 'none', reason: 'window' });
    const mem = newMemory();
    await tick(w.k, mem);
    await tick(w.k, mem);
    expect(w.reports.map((e) => e.type)).toEqual(['tripped']);
    w.live.length = 0;
    await tick(w.k, mem);
    expect(mem.tripped.size).toBe(0);
  });

  it('ignores a failing report', async () => {
    const w = await world([{ address: G1, guard: guard({ status: STATUS_TRIPPED }) }]);
    w.k.report = async () => Promise.reject(new Error('worker down'));
    decide.mockReturnValue({ kind: 'none', reason: 'x' });
    await expect(tick(w.k, newMemory())).resolves.toMatchObject({ guards: 1 });
  });

  it('skips guards whose pool or watch cannot be read', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    const [watch] = await findWatchPda({ poolState: POOL }, { programAddress: w.f.program });
    w.f.accounts.delete(watch);
    const r = await tick(w.k, newMemory());
    expect(decide).not.toHaveBeenCalled();
    expect(r.decisions).toEqual({});
  });

  it('gives decide the state it reads: balances, LP, reserves and the PumpSwap fee', async () => {
    const w = await world([{ address: G1, guard: guard() }]);
    w.f.token(W1, MINT, OWNER, 77n);
    decide.mockReturnValue({ kind: 'none', reason: 'x' });
    await tick(w.k, newMemory());
    const s = decide.mock.calls[0][0];
    expect(s).toMatchObject({ guardAddress: G1, balances: [77n], reserves: { base: 1_000_000n, quote: 5_000_000n }, feeBps: 100n, checkpointCount: 0, ownerTokenAccount: null });
  });

  it.each([
    ['full', 30n],
    ['short', 25n],
    ['none', 25n],
  ] as const)('reads the CPMM fee from its config (%s)', async (ammConfig, fee) => {
    const w = await world([{ address: G1, guard: guard() }], { cpmm: true, ammConfig });
    decide.mockReturnValue({ kind: 'sell', amount: 10n, floor: 9n, expected: 11n });
    await tick(w.k, newMemory());
    expect(decide.mock.calls[0][0].feeBps).toBe(fee);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
