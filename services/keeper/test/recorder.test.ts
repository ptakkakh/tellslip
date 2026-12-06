// The shadow log recorder over a fake chain and a fake CoinGecko proxy.
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Address, generateKeyPairSigner, getAddressEncoder } from '@solana/kit';
import { CLASS_INSIDER, DEX_PUMPSWAP, PUMPSWAP, RAYDIUM_CPMM, USDC, WSOL } from '@tellslip/sdk';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { repoRoot } from './repo';

import { History } from '../src/shadow/history';
import { RUN_FROM, RUN_UNTIL, Recorder, SALE_QUOTE, WATCH_DELAY_SECS } from '../src/shadow/recorder';
import { FakeChain } from './fake-chain';

const enc = getAddressEncoder();
const fresh = async () => (await generateKeyPairSigner()).address;
let POOL: Address, MINT: Address, BV: Address, QV: Address, LP: Address, W1: Address, OWNER: Address;

beforeAll(async () => {
  [POOL, MINT, BV, QV, LP, W1, OWNER] = await Promise.all(Array.from({ length: 7 }, fresh));
});
afterEach(() => vi.restoreAllMocks());

/** A PumpSwap pool: base side a, quote side b. */
function pumpPool(quote: Address, adjust = 0n) {
  const d = new Uint8Array(261);
  d.set([241, 154, 109, 4, 17, 177, 109, 188], 0);
  d.set(enc.encode(MINT), 43);
  d.set(enc.encode(quote), 75);
  d.set(enc.encode(LP), 107);
  d.set(enc.encode(BV), 139);
  d.set(enc.encode(QV), 171);
  new DataView(d.buffer).setBigUint64(203, 77n, true);
  new DataView(d.buffer).setBigUint64(245, BigInt.asUintN(64, adjust), true);
  new DataView(d.buffer).setBigInt64(253, adjust < 0n ? -1n : 0n, true);
  return d;
}

const created = (ms: number) => new Date(ms).toISOString();
const megafilter = (pools: { address: string; at: number; base?: string; quote?: string }[]) => ({
  data: {
    data: pools.map((p) => ({
      attributes: { address: p.address, pool_created_at: created(p.at) },
      relationships: { base_token: { data: { id: `solana_${p.base ?? MINT}` } }, quote_token: { data: { id: `solana_${p.quote ?? WSOL}` } } },
    })),
  },
});

function setup(opts: { cg?: (path: string) => Promise<unknown> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tellslip-shadow-'));
  const chain = new FakeChain();
  const logs: Record<string, unknown>[] = [];
  const cgCalls: string[] = [];
  const cg = opts.cg ?? (async () => ({}));
  const rec = new Recorder(chain.asChain(), dir, async (p) => (cgCalls.push(p), cg(p)), (l) => void logs.push(l));
  return { dir, chain, rec, logs, cgCalls };
}

const history = (over: object = {}) => ({
  creator: OWNER,
  firstSlot: 1n,
  firstT: 0,
  openingPrice: 0.001,
  truncated: false,
  candidates: [{ account: W1, owner: OWNER, balance: 5_000n, insider: 'creator' as const }],
  ...over,
});

describe('discover', () => {
  it('adds new pools inside the run, once, and saves them', async () => {
    const at = RUN_FROM + 60_000;
    const { rec, dir, logs, cgCalls } = setup({
      cg: async () =>
        megafilter([
          { address: POOL, at },
          { address: 'old', at: RUN_FROM - 1 },
          { address: 'future', at: RUN_UNTIL + 1 },
        ]),
    });
    await rec.discover(at);
    expect(cgCalls[0]).toBe(
      'onchain/pools/megafilter?networks=solana&dexes=pumpswap,raydium&sort=pool_created_at_desc&reserve_in_usd_min=20000&include=base_token,quote_token&page=1',
    );
    expect([...rec.pools.values()]).toEqual([{ pool: POOL, mint: MINT, quoteMint: WSOL, createdAt: at, status: 'pending' }]);
    expect(logs).toEqual([{ event: 'discovered', added: 1, total: 1 }]);
    expect(JSON.parse(readFileSync(join(dir, 'pools.json'), 'utf8'))).toHaveLength(1);
    await rec.discover(at);
    expect(logs).toHaveLength(1);
  });

  it('stops after the run, and reads an empty answer as no pools', async () => {
    const { rec, cgCalls, dir } = setup();
    await rec.discover(RUN_UNTIL + 1);
    expect(cgCalls).toHaveLength(0);
    await rec.discover(RUN_FROM);
    expect(existsSync(join(dir, 'pools.json'))).toBe(false);
  });

  it('reads a token id without the network prefix as it is, and a missing one as empty', async () => {
    const { rec } = setup({
      cg: async () => ({
        data: { data: [{ attributes: { address: POOL, pool_created_at: created(RUN_FROM) }, relationships: { base_token: { data: { id: 'plain' } } } }] },
      }),
    });
    await rec.discover(RUN_FROM);
    expect(rec.pools.get(POOL)).toMatchObject({ mint: 'plain', quoteMint: '' });
  });

  it('picks up where a restart left off', async () => {
    const first = setup({ cg: async () => megafilter([{ address: POOL, at: RUN_FROM }]) });
    await first.rec.discover(RUN_FROM);
    const again = new Recorder(first.chain.asChain(), first.dir, async () => ({}), () => {});
    expect(again.pools.get(POOL)?.status).toBe('pending');
  });
});

describe('start', () => {
  async function pending(s: ReturnType<typeof setup>, quote: Address = WSOL) {
    s.rec.pools.set(POOL, { pool: POOL, mint: MINT, quoteMint: quote, createdAt: RUN_FROM, status: 'pending' });
  }
  const due = RUN_FROM + WATCH_DELAY_SECS * 1000;

  it('waits 15 minutes after the pool opens', async () => {
    const s = setup();
    await pending(s);
    await s.rec.start(due - 1);
    expect(s.rec.pools.get(POOL)?.status).toBe('pending');
  });

  it('starts a PumpSwap watch with the CoinGecko holders, hashed, and the replay sale size', async () => {
    const s = setup({ cg: async () => ({ data: { data: { attributes: { holders: [{ address: OWNER }] } } } }) });
    await pending(s);
    s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(WSOL, -1_000_000_000n), lamports: 1n });
    s.chain.mint(MINT, null);
    s.chain.token(BV, MINT, POOL, 1_000_000n);
    s.chain.token(QV, WSOL, POOL, 11_000_000_000n);
    const candidates = vi.spyOn(History.prototype, 'candidates').mockResolvedValue(history());
    await s.rec.start(due);

    expect(candidates).toHaveBeenCalledWith({
      pool: POOL,
      mint: MINT,
      quoteMint: WSOL,
      wsol: true,
      baseVault: BV,
      quoteVault: QV,
      tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      topHolders: [{ owner: OWNER, fromCoinGecko: true }],
    });
    expect(s.cgCalls).toContain(`onchain/networks/solana/tokens/${MINT}/top_holders?holders=20`);
    const t = s.rec.trials.get(POOL)!;
    expect(t).toMatchObject({ pool: POOL, mint: MINT, quoteMint: WSOL, kind: DEX_PUMPSWAP, startSlot: '1000', creator: OWNER, lpBaseline: '0', baseVault: BV, quoteVault: QV });
    // 2 SOL at 1,000,000 base for 10 SOL of quote after the adjustment.
    expect(t.amount).toBe(((SALE_QUOTE[WSOL] * 1_000_000n) / 10_000_000_000n).toString());
    expect(t.topHoldersHash).toMatch(/^[0-9a-f]{64}$/);
    expect(t.watched).toEqual([expect.objectContaining({ account: W1, class: CLASS_INSIDER, baseline: '5000' })]);
    expect(s.rec.pools.get(POOL)?.status).toBe('active');
    expect(s.logs).toContainEqual({ event: 'watch_started', pool: POOL, watched: 1, truncated: false });
    expect(JSON.parse(readFileSync(join(s.dir, 'trials.json'), 'utf8'))[0].pool).toBe(POOL);
  });

  it('falls back to chain holders when CoinGecko fails, and records no hash', async () => {
    const s = setup({ cg: async () => Promise.reject(new Error('busy')) });
    await pending(s);
    s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(USDC.mainnet), lamports: 1n });
    const candidates = vi.spyOn(History.prototype, 'candidates').mockResolvedValue(history());
    await s.rec.start(due);
    expect(candidates.mock.calls[0][0]).toMatchObject({ topHolders: null, wsol: false, tokenProgram: '' });
    expect(s.rec.trials.get(POOL)).toMatchObject({ topHoldersHash: null, amount: '0' });
  });

  it('reads an answer without holders as an empty list', async () => {
    const s = setup({ cg: async () => ({ data: {} }) });
    await pending(s);
    s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(WSOL), lamports: 1n });
    const candidates = vi.spyOn(History.prototype, 'candidates').mockResolvedValue(history());
    await s.rec.start(due);
    expect(candidates.mock.calls[0][0].topHolders).toEqual([]);
  });

  it('starts a Raydium CPMM watch with its LP baseline and the quote on side a', async () => {
    const s = setup();
    await pending(s);
    const root = repoRoot();
    const cpmm = new Uint8Array(readFileSync(new URL('packages/sdk/test/fixtures/cpmm_pool_localnet.bin', root)));
    cpmm.set(enc.encode(WSOL), 168);
    s.chain.accounts.set(POOL, { address: POOL, owner: RAYDIUM_CPMM.mainnet, data: cpmm, lamports: 1n });
    vi.spyOn(History.prototype, 'candidates').mockResolvedValue(history());
    await s.rec.start(due);
    const t = s.rec.trials.get(POOL)!;
    expect(t.quoteMint).toBe(WSOL);
    expect(BigInt(t.lpBaseline)).toBeGreaterThan(0n);
  });

  it('skips pools it cannot watch, saying why', async () => {
    const cases: [string, (s: ReturnType<typeof setup>) => void][] = [
      ['not a PumpSwap or Raydium CPMM pool', () => {}],
      ['not a PumpSwap or Raydium CPMM pool', (s) => s.chain.accounts.set(POOL, { address: POOL, owner: RAYDIUM_CPMM.devnet, data: pumpPool(WSOL), lamports: 1n })],
      ['quote is not wSOL or USDC', (s) => s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(LP), lamports: 1n })],
      ['no history', (s) => {
        s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(WSOL), lamports: 1n });
        vi.spyOn(History.prototype, 'candidates').mockResolvedValue(null);
      }],
      ['error: Error: Not a Raydium CPMM or PumpSwap pool', (s) => s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: new Uint8Array(10), lamports: 1n })],
    ];
    for (const [reason, arrange] of cases) {
      const s = setup();
      await pending(s);
      arrange(s);
      await s.rec.start(due);
      expect(s.rec.pools.get(POOL)).toMatchObject({ status: 'skipped', reason });
      vi.restoreAllMocks();
    }
  });

  it('leaves active and skipped pools alone', async () => {
    const s = setup();
    s.rec.pools.set(POOL, { pool: POOL, mint: MINT, quoteMint: WSOL, createdAt: RUN_FROM, status: 'skipped' });
    const many = vi.spyOn(s.chain, 'many');
    await s.rec.start(due);
    expect(many).not.toHaveBeenCalled();
  });
});

describe('sample', () => {
  it('appends one line per trial with balances, reserves and LP', async () => {
    const s = setup();
    s.rec.trials.set(POOL, {
      pool: POOL,
      mint: MINT,
      quoteMint: WSOL,
      kind: DEX_PUMPSWAP,
      startT: 0,
      startSlot: '1',
      creator: OWNER,
      openingPrice: 1,
      truncated: false,
      lpBaseline: '0',
      amount: '1',
      baseVault: BV,
      quoteVault: QV,
      watched: [
        { account: W1, class: CLASS_INSIDER, owner: OWNER, baseline: '5', source: 'top_holders', fromCoinGecko: false },
        { account: OWNER, class: CLASS_INSIDER, owner: OWNER, baseline: '5', source: 'top_holders', fromCoinGecko: false },
      ],
      topHoldersHash: null,
    });
    s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(WSOL, -5n), lamports: 1n });
    s.chain.token(W1, MINT, OWNER, 3n);
    s.chain.token(BV, MINT, POOL, 100n);
    s.chain.token(QV, WSOL, POOL, 50n);
    s.chain.currentSlot = 42n;
    await s.rec.sample(RUN_FROM + 10_500);
    // The pool account gone: no adjustment, no LP.
    s.chain.accounts.delete(POOL);
    await s.rec.sample(RUN_FROM + 20_000);
    const lines = readFileSync(join(s.dir, 'samples.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toEqual({ pool: POOL, slot: '42', t: Math.floor((RUN_FROM + 10_500) / 1000), balances: ['3', '0'], base: '100', quote: '45', lp: '77' });
    expect(lines[1]).toMatchObject({ base: '100', quote: '50', lp: '0' });
  });

  it('records nothing after the run or without trials', async () => {
    const s = setup();
    const slot = vi.spyOn(s.chain, 'slot');
    await s.rec.sample(RUN_FROM);
    s.rec.trials.set(POOL, {} as never);
    await s.rec.sample(RUN_UNTIL + 1);
    expect(slot).not.toHaveBeenCalled();
  });

  it('reads the quote from side a when the pool lists it first', async () => {
    const s = setup();
    s.rec.trials.set(POOL, { pool: POOL, mint: MINT, quoteMint: MINT, baseVault: BV, quoteVault: QV, watched: [] } as never);
    s.chain.accounts.set(POOL, { address: POOL, owner: PUMPSWAP, data: pumpPool(WSOL, -5n), lamports: 1n });
    s.chain.token(BV, MINT, POOL, 100n);
    s.chain.token(QV, WSOL, POOL, 50n);
    await s.rec.sample(RUN_FROM);
    const line = JSON.parse(readFileSync(join(s.dir, 'samples.jsonl'), 'utf8').trim());
    expect([line.base, line.quote]).toEqual(['95', '50']);
  });
});

describe('cgClient', () => {
  it('calls the proxy with the recorder install id and fails on errors', async () => {
    const fetch = vi.fn(async () => new Response('{"a":1}'));
    vi.stubGlobal('fetch', fetch);
    expect(await Recorder.cgClient('https://w/v1/cg')('onchain/x')).toEqual({ a: 1 });
    expect(fetch).toHaveBeenCalledWith('https://w/v1/cg/onchain/x', { headers: { 'x-install-id': '7e1a0c3e-5b2d-4f6a-9c8e-1d2f3a4b5c6d' } });
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    await expect(Recorder.cgClient('https://w')('x')).rejects.toThrow('CoinGecko proxy 503');
    vi.unstubAllGlobals();
  });
});
