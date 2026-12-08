// The guard sheet over a fake chain: a real CPMM pool account (from the SDK's
// fixture), the gates arm checks, and the watch list from a pool history.
import { readFileSync } from 'node:fs';

import { type Address, address, generateKeyPairSigner, getAddressEncoder } from '@solana/kit';
import { type Config, CLASS_EARLY, CLASS_INSIDER, RAYDIUM_CPMM, TOKEN_PROGRAM, ata, findWatchPda, readPool } from '@tellslip/sdk';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { cachedCandidates, programPools, sheet, type SheetDeps } from '../src/sheet';
import type { PoolHistory } from '../src/shadow/history';
import { FakeChain } from './fake-chain';
import { repoRoot } from './repo';

const enc = getAddressEncoder();
const fresh = async () => (await generateKeyPairSigner()).address;
const data = new Uint8Array(readFileSync(new URL('packages/sdk/test/fixtures/cpmm_pool_localnet.bin', repoRoot())));
const pool = readPool(data);
const BASE = address('5jtbhoRGkN21Qjys3WT5GRJXLz6RExkbZ7UDAZJ7iCJw');
const QUOTE = address('ATikWvMjicDEBMfU85myYGNXNFm8XDArRQefyUcbGZsT');
const POOL = address('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
const CPMM = RAYDIUM_CPMM.devnet;
const quoteIsA = pool.a.mint === QUOTE;
const [baseSide, quoteSide] = quoteIsA ? [pool.b, pool.a] : [pool.a, pool.b];
const [baseVault, quoteVault] = [baseSide.vault, quoteSide.vault];
/** Vault balances that price as `base` and `quote` after the pool's fee adjustments. */
const vaults = (base: bigint, quote: bigint) => [base - baseSide.adjust, quote - quoteSide.adjust] as const;

let OWNER: Address, I1: Address, I2: Address, E1: Address, E2: Address, AI1: Address, AI2: Address, AE1: Address, AE2: Address, AO: Address;

beforeAll(async () => {
  [OWNER, I1, I2, E1, E2, AI1, AI2, AE1, AE2, AO] = await Promise.all(Array.from({ length: 10 }, fresh));
});

const config = (o: Partial<Config> = {}): Config => ({
  discriminator: new Uint8Array(8),
  admin: OWNER,
  keepers: [],
  dexPrograms: [CPMM, address('11111111111111111111111111111111')],
  quoteMints: [QUOTE, address('11111111111111111111111111111111')],
  minPoolQuote: [50n, 0n],
  maxGuardQuote: [2_000n, 0n],
  globalCapQuote: [1_000_000n, 0n],
  armedQuote: [0n, 0n],
  ownerReserveBps: 100,
  holdSlots: 10,
  keeperWindowSlots: 75,
  paused: false,
  bump: 255,
  ...o,
});

function lpMint(f: FakeChain, supply: bigint) {
  const d = new Uint8Array(82);
  new DataView(d.buffer).setBigUint64(36, supply, true);
  f.accounts.set(pool.lpMint, { address: pool.lpMint, owner: TOKEN_PROGRAM, data: d, lamports: 1n });
}

const history = (): PoolHistory => ({
  creator: I1,
  firstSlot: 100n,
  firstT: 1_765_000_000,
  openingPrice: 0.001,
  truncated: false,
  candidates: [
    { account: AI1, owner: I1, balance: 4_000_000n, insider: 'creator' },
    { account: AI2, owner: I2, balance: 3_000_000n, insider: 'recipient' },
    { account: AE1, owner: E1, balance: 2_000_000n, topHolder: true, firstBuySecs: 30, firstBuyPrice: 0.001 },
    { account: AE2, owner: E2, balance: 1_000_000n, topHolder: true, firstBuySecs: 60, firstBuyPrice: 0.0015 },
  ],
});

function world(o: { cfg?: Partial<Config>; lp?: bigint; watch?: boolean; hist?: PoolHistory | null; pools?: { address: Address; data: Uint8Array }[] } = {}) {
  const f = new FakeChain();
  f.mint(BASE, null);
  f.mint(QUOTE, null);
  const [b, q] = vaults(100_000_000n, 100_000n);
  f.token(baseVault, BASE, POOL, b);
  f.token(quoteVault, QUOTE, POOL, q);
  lpMint(f, o.lp ?? 10n);
  const initWatch = vi.fn(async () => {});
  const candidates = vi.fn(async () => (o.hist === undefined ? history() : o.hist));
  const pools = vi.fn(async (program: Address) => (program === CPMM ? (o.pools ?? [{ address: POOL, data }]) : []));
  const deps: SheetDeps = { chain: f.asChain(), cluster: 'devnet', config: async () => config(o.cfg), pools, candidates, initWatch };
  return { f, deps, initWatch, candidates, pools };
}

describe('sheet', () => {
  it('builds the sheet arm needs, without the owner, and makes the watch', async () => {
    const { deps, initWatch, candidates, pools, f } = world();
    const holders = history();
    holders.candidates.push({ account: AO, owner: OWNER, balance: 9_000_000n, insider: 'recipient' });
    candidates.mockResolvedValueOnce(holders);
    const s = await sheet(deps, BASE, OWNER);
    if ('refused' in s) throw new Error(s.refused);
    const [watch] = await findWatchPda({ poolState: POOL }, { programAddress: f.program });
    expect(s).toMatchObject({
      cluster: 'devnet',
      mint: BASE,
      pool: POOL,
      dexProgram: CPMM,
      watch,
      lpMint: pool.lpMint,
      quoteMint: QUOTE,
      tokenProgram: TOKEN_PROGRAM,
      quoteTokenProgram: TOKEN_PROGRAM,
      ownerTokenAccount: await ata(OWNER, BASE),
      ownerQuoteAccount: await ata(OWNER, QUOTE),
      maxAmount: '1000000',
      reserves: { base: '100000000', quote: '100000' },
      createdAt: 1_765_000_000,
    });
    expect(s.watched).toEqual([
      { account: AI1, owner: I1, class: CLASS_INSIDER, source: 'creator', balance: '4000000' },
      { account: AI2, owner: I2, class: CLASS_INSIDER, source: 'recipient', balance: '3000000' },
      { account: AE1, owner: E1, class: CLASS_EARLY, source: 'early_buyer', balance: '2000000', firstBuySecs: 30 },
      { account: AE2, owner: E2, class: CLASS_EARLY, source: 'early_buyer', balance: '1000000', firstBuySecs: 60 },
    ]);
    expect(candidates).toHaveBeenCalledWith({ pool: POOL, mint: BASE, quoteMint: QUOTE, wsol: false, baseVault, quoteVault, tokenProgram: TOKEN_PROGRAM, topHolders: null });
    expect(pools).toHaveBeenCalledTimes(1);
    expect(initWatch).toHaveBeenCalledWith(POOL);
  });

  it('leaves an existing watch alone', async () => {
    const { deps, initWatch, f } = world();
    const [watch] = await findWatchPda({ poolState: POOL }, { programAddress: f.program });
    f.accounts.set(watch, { address: watch, owner: f.program, data: new Uint8Array(8), lamports: 1n });
    expect(await sheet(deps, BASE, OWNER)).not.toHaveProperty('refused');
    expect(initWatch).not.toHaveBeenCalled();
  });

  it('reads a missing LP mint as all burned and a missing quote mint as the token program', async () => {
    const w = world();
    w.f.accounts.delete(pool.lpMint);
    w.f.accounts.delete(QUOTE);
    expect(await sheet(w.deps, BASE, OWNER)).toMatchObject({ quoteTokenProgram: TOKEN_PROGRAM, maxAmount: '1000000' });
  });

  it('refuses what arm would refuse, with the reason', async () => {
    const refused = async (w: ReturnType<typeof world>, mint: Address = BASE) => {
      const s = await sheet(w.deps, mint, OWNER);
      return 'refused' in s ? s.refused : null;
    };
    expect(await refused(world({ cfg: { paused: true } }))).toMatch(/paused/);
    expect(await refused(world(), address('11111111111111111111111111111112'))).toMatch(/does not exist/);
    const minted = world();
    minted.f.mint(BASE, OWNER);
    expect(await refused(minted)).toMatch(/mint more/);
    expect(await refused(world({ pools: [] }))).toMatch(/No pool/);
    expect(await refused(world({ pools: [{ address: POOL, data: new Uint8Array(10) }] }))).toMatch(/No pool/);
    expect(await refused(world({ cfg: { quoteMints: [BASE, address('11111111111111111111111111111111')] } }))).toMatch(/No pool/);
    expect(await refused(world({ cfg: { quoteMints: [address('11111111111111111111111111111112'), address('11111111111111111111111111111113')] } }))).toMatch(/No pool/);
    expect(await refused(world({ lp: pool.lpSupply }))).toMatch(/burned/);
    expect(await refused(world({ hist: null }))).toMatch(/no history/);
    const empty = world();
    empty.f.accounts.delete(quoteVault);
    empty.f.accounts.delete(baseVault);
    expect(await refused(empty)).toMatch(/too small/);
    const none = history();
    none.candidates = [];
    expect(await refused(world({ hist: none }))).toMatch(/No insiders/);
    const heavy = history();
    heavy.candidates[0].balance = 50_000_000n;
    expect(await refused(world({ hist: heavy }))).toMatch(/halve/);
  });

  it('picks the deepest allowed pool of the mint', async () => {
    const shallow = address('5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy');
    const other = Uint8Array.from(data);
    // A second pool with its own vaults: copy the layout, then move both vaults.
    const v1 = await fresh();
    const v2 = await fresh();
    other.set(enc.encode(v1), 72);
    other.set(enc.encode(v2), 104);
    const w = world({ pools: [{ address: shallow, data: other }, { address: POOL, data }] });
    const [b, q] = quoteIsA ? [v2, v1] : [v1, v2];
    w.f.token(b, BASE, shallow, vaults(100_000_000n, 60_000n)[0]);
    w.f.token(q, QUOTE, shallow, vaults(100_000_000n, 60_000n)[1]);
    const s = await sheet(w.deps, BASE, OWNER);
    expect(s).toMatchObject({ pool: POOL });
    w.f.token(q, QUOTE, shallow, vaults(0n, 200_000n)[1]);
    expect(await sheet(w.deps, BASE, OWNER)).toMatchObject({ pool: shallow });
  });
});

describe('programPools', () => {
  it('asks for each mint offset of a CPMM pool, and the base offset of PumpSwap', async () => {
    const calls: { program: string; filters: unknown[] }[] = [];
    const chain = {
      rpc: {
        getProgramAccounts: (program: string, o: { filters: unknown[] }) => ({
          send: async () => {
            calls.push({ program, filters: o.filters });
            return [{ pubkey: POOL, account: { data: [Buffer.from(data).toString('base64'), 'base64'] } }];
          },
        }),
      },
    };
    const pump = address('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA');
    const read = programPools(chain as never, pump);
    const got = await read(CPMM, BASE);
    expect(got).toEqual([{ address: POOL, data }]);
    expect(calls.map((c) => c.filters)).toEqual([
      [{ memcmp: { offset: 168n, bytes: BASE, encoding: 'base58' } }, { dataSize: 637n }],
      [{ memcmp: { offset: 200n, bytes: BASE, encoding: 'base58' } }, { dataSize: 637n }],
    ]);
    calls.length = 0;
    await read(pump, BASE);
    expect(calls).toEqual([{ program: pump, filters: [{ memcmp: { offset: 43n, bytes: BASE, encoding: 'base58' } }] }]);
  });
});

describe('cachedCandidates', () => {
  it('reads a mint once per window, and again after a failure', async () => {
    let t = 0;
    const read = vi.fn(async () => history());
    const cached = cachedCandidates(read, 1_000, () => t);
    const input = { mint: BASE } as never;
    await cached(input);
    t = 999;
    await cached(input);
    expect(read).toHaveBeenCalledTimes(1);
    t = 1_000;
    await cached(input);
    expect(read).toHaveBeenCalledTimes(2);
    read.mockRejectedValueOnce(new Error('rpc'));
    t = 3_000;
    await expect(cached(input)).rejects.toThrow('rpc');
    await cached(input);
    expect(read).toHaveBeenCalledTimes(4);
  });
});
