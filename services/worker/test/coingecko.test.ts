import { afterEach, describe, expect, it, vi } from 'vitest';

import { governor } from '../src/coingecko';
import { call, makeEnv, mockFetch, ok } from './helpers';

const MINT = 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump';

afterEach(() => vi.unstubAllGlobals());

describe('CoinGecko proxy', () => {
  it('needs an install id', async () => {
    const res = await call(makeEnv(), `/v1/cg/onchain/networks/solana/tokens/${MINT}/info`, { install: null });
    expect(res.status).toBe(401);
  });

  it('refuses paths and parameters off the list', async () => {
    const env = makeEnv();
    mockFetch(() => ok({}));
    expect((await call(env, '/v1/cg/coins/markets')).status).toBe(404);
    expect((await call(env, `/v1/cg/onchain/networks/eth/tokens/${MINT}/info`)).status).toBe(404);
    expect((await call(env, `/v1/cg/onchain/networks/solana/tokens/${MINT}/top_holders?holders=500`)).status).toBe(400);
    expect((await call(env, `/v1/cg/onchain/networks/solana/tokens/${MINT}/info?x_cg_pro_api_key=1`)).status).toBe(400);
    expect((await call(env, `/v1/cg/onchain/wallets/${MINT}/balances`)).status).toBe(400);
  });

  it('adds the key upstream, caches under 24 hours and returns the time and attribution', async () => {
    const env = makeEnv();
    const calls = mockFetch(() => ok({ data: { attributes: { holders: [] } } }));
    const path = `/v1/cg/onchain/networks/solana/tokens/${MINT}/top_holders?holders=20`;
    const first = (await (await call(env, path)).json()) as Record<string, unknown>;
    const second = (await (await call(env, path)).json()) as Record<string, unknown>;
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${MINT}/top_holders?holders=20`);
    expect(new Headers(calls[0].init?.headers).get('x-cg-pro-api-key')).toBe('test-key');
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.fetched_at).toBe(first.fetched_at);
    expect(String(first.attribution)).toContain('CoinGecko');
    for (const { ttl } of env.CACHE.map.values()) expect(ttl).toBeLessThanOrEqual(86_400);
  });

  it('never returns the key and does not cache errors', async () => {
    const env = makeEnv();
    mockFetch(() => ok({ error: 'nope' }, 500));
    const res = await call(env, `/v1/cg/onchain/networks/solana/tokens/${MINT}/info`);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('test-key');
    expect(env.CACHE.map.size).toBe(0);
  });

  it('limits each install', async () => {
    const env = makeEnv();
    mockFetch(() => ok({}));
    let last = 200;
    for (let i = 0; i < 61; i++) last = (await call(env, `/v1/cg/onchain/networks/solana/tokens/${MINT}/info`)).status;
    expect(last).toBe(429);
  });
});

describe('governor', () => {
  it('pauses fresh calls under 5% of monthly credits and serves only the cache', async () => {
    const env = makeEnv();
    mockFetch(() => ok({ monthly_call_credit: 500_000, current_remaining_monthly_calls: 20_000 }));
    expect(await governor(env)).toEqual({ paused: true });
    const res = await call(env, `/v1/cg/onchain/networks/solana/tokens/${MINT}/info`);
    expect(res.status).toBe(503);

    mockFetch(() => ok({ monthly_call_credit: 500_000, current_remaining_monthly_calls: 400_000 }));
    expect(await governor(env)).toEqual({ paused: false });
  });
});
