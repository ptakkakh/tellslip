import { afterEach, describe, expect, it, vi } from 'vitest';

import { call, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const one = (method: string) => ({ jsonrpc: '2.0', id: 1, method, params: [] });
const body = (method: string) => JSON.stringify(one(method));
const post = (cluster: string, payload: string) => call(makeEnv(), `/v1/rpc/${cluster}`, { method: 'POST', body: payload });

const ALLOWED = [
  'getAccountInfo',
  'getBalance',
  'getBlockHeight',
  'getBlockTime',
  'getFeeForMessage',
  'getLatestBlockhash',
  'getMinimumBalanceForRentExemption',
  'getMultipleAccounts',
  'getProgramAccounts',
  'getSignatureStatuses',
  'getSignaturesForAddress',
  'getSlot',
  'getTokenAccountBalance',
  'getTokenAccountsByOwner',
  'getTransaction',
  'isBlockhashValid',
  'sendTransaction',
  'simulateTransaction',
];

describe('RPC relay', () => {
  it('passes the call as it is to the named cluster and never caches the answer', async () => {
    const calls = mockFetch(() => ok({ jsonrpc: '2.0', id: 1, result: 5 }, 201));
    const res = await post('devnet', body('getSlot'));
    expect(res.status).toBe(201);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 1, result: 5 });
    expect(calls[0].url).toBe('https://rpc.devnet.test');
    expect(calls[0].init?.method).toBe('POST');
    expect(new Headers(calls[0].init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(one('getSlot'));
  });

  it('sends mainnet calls to the mainnet RPC', async () => {
    const calls = mockFetch(() => ok({}));
    await post('mainnet', body('getSlot'));
    expect(calls[0].url).toBe('https://rpc.mainnet.test');
  });

  it.each(ALLOWED)('allows %s', async (method) => {
    mockFetch(() => ok({}));
    expect((await post('devnet', body(method))).status).toBe(200);
  });

  it('allows a batch of up to 20 calls', async () => {
    const calls = mockFetch(() => ok([]));
    const batch = Array.from({ length: 20 }, () => one('getSlot'));
    expect((await post('devnet', JSON.stringify(batch))).status).toBe(200);
    expect(JSON.parse(String(calls[0].init?.body))).toHaveLength(20);
  });

  it('refuses an empty batch and one over 20 calls', async () => {
    mockFetch(() => ok({}));
    for (const n of [0, 21]) {
      const res = await post('devnet', JSON.stringify(Array.from({ length: n }, () => one('getSlot'))));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Between 1 and 20 calls' });
    }
  });

  it('refuses other methods, other versions and malformed calls, naming the method', async () => {
    const calls = mockFetch(() => ok({}));
    const cases: [string, string][] = [
      [body('requestAirdrop'), 'Method not allowed: requestAirdrop'],
      [JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'getSlot' }), 'Method not allowed: getSlot'],
      [JSON.stringify({ jsonrpc: '2.0', id: 1, method: 7 }), 'Method not allowed: 7'],
      [JSON.stringify([one('getSlot'), null]), 'Method not allowed: undefined'],
      [JSON.stringify([one('getSlot'), one('requestAirdrop')]), 'Method not allowed: requestAirdrop'],
    ];
    for (const [payload, error] of cases) {
      const res = await post('devnet', payload);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error });
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses unknown clusters', async () => {
    mockFetch(() => ok({}));
    const res = await post('testnet', body('getSlot'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Unknown cluster' });
  });
});
