import { afterEach, describe, expect, it, vi } from 'vitest';

import { call, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const body = (method: string) => JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] });

describe('RPC relay', () => {
  it('passes allowed methods to the named cluster', async () => {
    const calls = mockFetch(() => ok({ jsonrpc: '2.0', id: 1, result: 5 }));
    const res = await call(makeEnv(), '/v1/rpc/devnet', { method: 'POST', body: body('getSlot') });
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe('https://rpc.devnet.test');
  });

  it('refuses other methods and unknown clusters', async () => {
    mockFetch(() => ok({}));
    expect((await call(makeEnv(), '/v1/rpc/devnet', { method: 'POST', body: body('requestAirdrop') })).status).toBe(403);
    expect((await call(makeEnv(), '/v1/rpc/testnet', { method: 'POST', body: body('getSlot') })).status).toBe(404);
  });
});
