// Chain over a stubbed fetch: the JSON-RPC requests it sends and how it reads
// the answers, without a validator.
import { type Address, generateKeyPairSigner, getBase64Decoder } from '@solana/kit';
import { GUARD_DISCRIMINATOR, findConfigPda, getConfigEncoder, getGuardEncoder } from '@tellslip/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Chain } from '../src/chain';

type Req = { method: string; params: unknown[]; id: number };
type Answer = { result?: unknown; status?: number };

const URL_ = 'http://rpc.test';
const b64 = (d: Uint8Array) => getBase64Decoder().decode(d);
const addr = async () => (await generateKeyPairSigner()).address;

let requests: Req[];
let answer: (r: Req) => Answer;

beforeEach(() => {
  requests = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    expect(url).toBe(URL_);
    const req = JSON.parse(init.body) as Req;
    requests.push(req);
    const a = answer(req);
    if (a.status && a.status !== 200) return new Response('slow down', { status: a.status, statusText: 'Too Many Requests' });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: a.result }), { headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const account = (owner: Address, data: Uint8Array, lamports = 5) => ({ data: [b64(data), 'base64'], executable: false, lamports, owner, rentEpoch: 0, space: data.length });

describe('Chain', () => {
  it('reads the confirmed slot', async () => {
    answer = () => ({ result: 4242 });
    expect(await new Chain(URL_).slot()).toBe(4242n);
    expect(requests[0].method).toBe('getSlot');
    expect(requests[0].params).toEqual([{ commitment: 'confirmed' }]);
  });

  it('takes the block time, or the wall clock when the node has none', async () => {
    answer = () => ({ result: 1_765_000_123 });
    const chain = new Chain(URL_);
    expect(await chain.now(77n)).toBe(1_765_000_123n);
    expect(requests[0]).toMatchObject({ method: 'getBlockTime', params: [77] });

    vi.useFakeTimers({ now: 1_800_000_000_500, toFake: ['Date'] });
    answer = () => ({ result: null });
    expect(await chain.now(78n)).toBe(1_800_000_000n);
    answer = () => {
      throw new Error('down');
    };
    expect(await chain.now(79n)).toBe(1_800_000_000n);
  });

  it('reads accounts in chunks of 100, once each, skipping missing ones', async () => {
    const owner = await addr();
    const addresses = await Promise.all(Array.from({ length: 150 }, addr));
    answer = (r) => {
      const [keys, opts] = r.params as [string[], unknown];
      expect(opts).toEqual({ encoding: 'base64', commitment: 'confirmed' });
      return { result: { context: { slot: 1 }, value: keys.map((k, i) => (i % 2 ? null : account(owner, new Uint8Array([keys.indexOf(k) % 256, 7]), 9))) } };
    };
    const got = await new Chain(URL_).many([...addresses, addresses[0], addresses[149]]);
    expect(requests.map((r) => (r.params[0] as string[]).length)).toEqual([100, 50]);
    expect(got.size).toBe(75);
    expect(got.get(addresses[0])).toEqual({ address: addresses[0], owner, data: new Uint8Array([0, 7]), lamports: 9n });
    expect(got.get(addresses[102])).toEqual({ address: addresses[102], owner, data: new Uint8Array([2, 7]), lamports: 9n });
    expect(got.has(addresses[1])).toBe(false);
  });

  it('sends nothing for no addresses', async () => {
    answer = () => ({ result: null });
    expect((await new Chain(URL_).many([])).size).toBe(0);
    expect(requests).toEqual([]);
  });

  it('decodes the config at its PDA, and names the cluster when there is none', async () => {
    const program = await addr();
    const admin = await addr();
    const [pda] = await findConfigPda({ programAddress: program });
    const config = getConfigEncoder().encode({
      admin,
      keepers: [admin, admin, admin],
      dexPrograms: [admin, admin],
      quoteMints: [admin, admin],
      minPoolQuote: [50n, 1n],
      maxGuardQuote: [2n, 1n],
      globalCapQuote: [9n, 1n],
      armedQuote: [0n, 0n],
      ownerReserveBps: 100,
      holdSlots: 3,
      keeperWindowSlots: 75,
      paused: false,
      bump: 254,
    });
    answer = (r) => ({ result: { context: { slot: 1 }, value: [(r.params[0] as string[])[0] === pda ? account(program, new Uint8Array(config)) : null] } });
    const got = await new Chain(URL_, program).config();
    expect(got).toMatchObject({ admin, minPoolQuote: [50n, 1n], holdSlots: 3, keeperWindowSlots: 75, ownerReserveBps: 100, paused: false });

    answer = () => ({ result: { context: { slot: 1 }, value: [null] } });
    await expect(new Chain(URL_, program).config()).rejects.toThrow(`No Tellslip config at ${pda} on ${URL_}`);
  });

  it('lists guards by their discriminator', async () => {
    const program = await addr();
    const [owner, mint, pool, guardAddress] = await Promise.all([addr(), addr(), addr(), addr()]);
    const guard = getGuardEncoder().encode({
      owner,
      mint,
      pool,
      ownerTokenAccount: owner,
      ownerQuoteAccount: owner,
      amount: 10n,
      quoteValue: 20n,
      quoteIndex: 0,
      armedSlot: 5n,
      expiresAt: 99n,
      lpBaseline: 0n,
      status: 1,
      conditionSince: 0n,
      trippedSlot: 0n,
      watched: [],
      bump: 250,
    });
    answer = () => ({ result: [{ pubkey: guardAddress, account: account(program, new Uint8Array(guard)) }] });
    const got = await new Chain(URL_, program).guards();
    expect(got).toHaveLength(1);
    expect(got[0].address).toBe(guardAddress);
    expect(got[0].guard).toMatchObject({ owner, mint, pool, amount: 10n, quoteValue: 20n, expiresAt: 99n, status: 1 });
    expect(requests[0].method).toBe('getProgramAccounts');
    const [p, opts] = requests[0].params as [string, { encoding: string; commitment: string; filters: unknown[] }];
    expect(p).toBe(program);
    expect(opts.encoding).toBe('base64');
    expect(opts.commitment).toBe('confirmed');
    expect(opts.filters).toEqual([{ memcmp: { offset: 0, bytes: expect.any(String), encoding: 'base58' } }]);
    expect(GUARD_DISCRIMINATOR).toHaveLength(8);
  });

  it('retries a rate-limited call with backoff, then gives up after six tries', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    let calls = 0;
    answer = () => (++calls < 3 ? { status: 429 } : { result: 9 });
    const slot = new Chain(URL_).slot();
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await slot).toBe(9n);

    calls = 0;
    answer = () => (++calls, { status: 429 });
    const failing = new Chain(URL_).slot();
    const caught = failing.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500 + 1000 + 2000 + 4000 + 8000);
    expect(await caught).toBeInstanceOf(Error);
    expect(calls).toBe(6);
  });

  it('does not retry other failures', async () => {
    let calls = 0;
    answer = () => (++calls, { status: 500 });
    await expect(new Chain(URL_).slot()).rejects.toThrow();
    expect(calls).toBe(1);
  });
});
