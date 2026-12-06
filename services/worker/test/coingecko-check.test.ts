// The allow list, parameter by parameter, and the proxy's error mapping and
// credit governor.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { check, governor } from '../src/coingecko';
import { HttpError } from '../src/http';
import { call, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const MINT = 'So11111111111111111111111111111111111111112';
const WALLET = 'Hd7Ve3mVjMXgsyBQS6TE9H3A2QYm6ci3YDdnCpUW8wLs';
const P = {
  info: `onchain/networks/solana/tokens/${MINT}/info`,
  holders: `onchain/networks/solana/tokens/${MINT}/top_holders`,
  transfers: `onchain/networks/solana/wallets/${WALLET}/transfers`,
  balances: `onchain/wallets/${WALLET}/balances`,
  megafilter: 'onchain/pools/megafilter',
  pool: `onchain/networks/solana/pools/${MINT}`,
  price: `onchain/simple/networks/solana/token_price/${MINT},${WALLET}`,
};

const q = (s: string) => new URLSearchParams(s);
const error = (path: string, query: string) => {
  try {
    check(path, q(query));
  } catch (e) {
    return e instanceof HttpError ? `${e.status} ${e.message}` : String(e);
  }
  return 'ok';
};

describe('check', () => {
  it('names each route', () => {
    expect(check(P.info, q('')).route.name).toBe('token_info');
    expect(check(P.holders, q('')).route.name).toBe('top_holders');
    expect(check(P.transfers, q('')).route.name).toBe('wallet_transfers');
    expect(check(P.balances, q('networks=solana')).route.name).toBe('wallet_balances');
    expect(check(P.megafilter, q('networks=solana')).route.name).toBe('megafilter');
    expect(check(P.pool, q('')).route.name).toBe('pool');
    expect(check(P.price, q('')).route.name).toBe('token_price');
  });

  it('refuses paths off the list, other networks and extra segments', () => {
    for (const path of [
      'coins/bitcoin',
      `onchain/networks/eth/tokens/${MINT}/info`,
      `x/onchain/networks/solana/tokens/${MINT}/info`,
      `${P.info}/more`,
      `onchain/networks/solana/tokens/short/info`,
    ]) {
      expect(error(path, '')).toBe('404 Not an allowed CoinGecko path');
    }
  });

  it('sorts the query so the same request has one cache key', () => {
    expect(check(P.holders, q('include_pnl_details=true&holders=20')).query).toBe('holders=20&include_pnl_details=true');
    expect(check(P.transfers, q('cursor=a%3Db')).query).toBe('cursor=a%3Db');
  });

  it('refuses a repeated parameter and an unknown one', () => {
    expect(error(P.holders, 'holders=1&holders=2')).toBe('400 Query parameter not allowed: holders');
    expect(error(P.info, 'x=1')).toBe('400 Query parameter not allowed: x');
  });

  it('needs the required parameters', () => {
    expect(error(P.balances, '')).toBe('400 Missing networks');
    expect(error(P.megafilter, 'page=1')).toBe('400 Missing networks');
  });

  const cases: [string, string, string, boolean][] = [
    // integers: digits only, from 1 to the route's maximum
    [P.holders, 'holders', '1', true],
    [P.holders, 'holders', '40', true],
    [P.holders, 'holders', '0', false],
    [P.holders, 'holders', '41', false],
    [P.holders, 'holders', '1x', false],
    [P.holders, 'holders', 'x1', false],
    [P.holders, 'holders', '-1', false],
    [P.holders, 'include_pnl_details', 'true', true],
    [P.holders, 'include_pnl_details', 'false', true],
    [P.holders, 'include_pnl_details', 'truex', false],
    [P.holders, 'include_pnl_details', 'xfalse', false],
    // dates: a day, or a day and a time to the minute
    [P.transfers, 'from', '2026-12-01', true],
    [P.transfers, 'from', '2026-12-01T10:00', true],
    [P.transfers, 'to', '2026-1-01', false],
    [P.transfers, 'to', '2026-12-1', false],
    [P.transfers, 'to', '226-12-01', false],
    [P.transfers, 'to', 'x2026-12-01', false],
    [P.transfers, 'to', '2026-12-01x', false],
    [P.transfers, 'to', '2026-12-01T1:00', false],
    [P.transfers, 'to', '2026-12-01T10:0', false],
    [P.transfers, 'to', '2026-12-01T', false],
    [P.transfers, 'to', 'aaaa-bb-cc', false],
    [P.transfers, 'token', MINT, true],
    [P.transfers, 'token', `${MINT}0`, false],
    [P.transfers, 'token', `0${MINT}`, false],
    [P.transfers, 'direction', 'in', true],
    [P.transfers, 'direction', 'out', true],
    [P.transfers, 'direction', 'inx', false],
    [P.transfers, 'direction', 'xout', false],
    [P.transfers, 'per_page', '300', true],
    [P.transfers, 'per_page', '301', false],
    [P.transfers, 'cursor', 'abc_-=', true],
    [P.transfers, 'cursor', 'a'.repeat(201), false],
    [P.transfers, 'cursor', 'a b', false],
    // numbers: digits with an optional decimal part
    [P.balances, 'value_usd_min', '10', true],
    [P.balances, 'value_usd_min', '10.5', true],
    [P.balances, 'value_usd_min', '10.', false],
    [P.balances, 'value_usd_min', '.5', false],
    [P.balances, 'value_usd_min', 'x10', false],
    [P.balances, 'value_usd_min', '10x', false],
    [P.balances, 'value_usd_min', '1.5x', false],
    [P.balances, 'reserve_in_usd_min', '20000', true],
    [P.balances, 'token_type', 'native', true],
    [P.balances, 'token_type', 'non_native', true],
    [P.balances, 'token_type', 'nativex', false],
    [P.balances, 'page', '20', true],
    [P.balances, 'page', '21', false],
    [P.balances, 'per_page', '100', true],
    [P.balances, 'per_page', '101', false],
    [P.megafilter, 'dexes', 'pumpswap,raydium', true],
    [P.megafilter, 'dexes', 'a,b,c,d,e', true],
    [P.megafilter, 'dexes', 'a,b,c,d,e,f', false],
    [P.megafilter, 'dexes', 'Pump', false],
    [P.megafilter, 'sort', 'pool_created_at_desc', true],
    [P.megafilter, 'sort', 'a'.repeat(41), false],
    [P.megafilter, 'page', '10', true],
    [P.megafilter, 'page', '11', false],
    [P.megafilter, 'pool_created_hour_max', '1.5', true],
    [P.megafilter, 'include', 'base_token,quote_token,dex', true],
    [P.megafilter, 'include', 'base_token,base_token,base_token,dex', false],
    [P.megafilter, 'include', 'owner', false],
    [P.pool, 'include', 'dex', true],
    [P.pool, 'include', 'dexx', false],
    [P.price, 'include_24hr_price_change', 'true', true],
    [P.price, 'include_market_cap', 'false', true],
    [P.price, 'include_market_cap', 'yes', false],
  ];

  it.each(cases)('%s %s=%s allowed: %s', (path, key, value, allowed) => {
    const base = path === P.balances || path === P.megafilter ? 'networks=solana&' : '';
    const params = `${base}${key}=${encodeURIComponent(value)}`;
    expect(error(path, params)).toBe(allowed ? 'ok' : `400 Query parameter not allowed: ${key}`);
  });

  it('allows up to 30 tokens in one price request', () => {
    const many = Array.from({ length: 30 }, () => MINT).join(',');
    expect(error(`onchain/simple/networks/solana/token_price/${many}`, '')).toBe('ok');
    expect(error(`onchain/simple/networks/solana/token_price/${many},${MINT}`, '')).toBe('404 Not an allowed CoinGecko path');
  });
});

describe('proxy upstream', () => {
  const get = (env = makeEnv()) => call(env, `/v1/cg/${P.info}`);

  it('calls CoinGecko with the key and asks for JSON, with the query when there is one', async () => {
    const calls = mockFetch(() => ok({ data: 1 }));
    await get();
    expect(calls[0].url).toBe(`https://pro-api.coingecko.com/api/v3/${P.info}`);
    const h = new Headers(calls[0].init?.headers);
    expect(h.get('x-cg-pro-api-key')).toBe('test-key');
    expect(h.get('accept')).toBe('application/json');
    await call(makeEnv(), `/v1/cg/${P.holders}?holders=5`);
    expect(calls[1].url).toBe(`https://pro-api.coingecko.com/api/v3/${P.holders}?holders=5`);
  });

  it('keys the cache by path and query and stamps the fetch time', async () => {
    const env = makeEnv();
    mockFetch(() => ok({ data: 1 }));
    const body = (await (await get(env)).json()) as { fetched_at: string; cached: boolean };
    expect(body.cached).toBe(false);
    expect(Date.parse(body.fetched_at)).not.toBeNaN();
    expect([...env.CACHE.map.keys()]).toEqual([`cg:${P.info}?`]);
    expect(JSON.parse(env.CACHE.map.get(`cg:${P.info}?`)!.value)).toEqual({ data: { data: 1 }, fetched_at: body.fetched_at });
  });

  it('maps upstream errors to messages the app can show', async () => {
    for (const [status, expected] of [
      [404, [404, 'CoinGecko has no data for this yet']],
      [429, [503, 'CoinGecko is busy, try again in a minute']],
      [500, [502, 'CoinGecko answered 500']],
    ] as const) {
      mockFetch(() => new Response('', { status }));
      const res = await get();
      expect(res.status).toBe(expected[0]);
      expect(await res.json()).toEqual({ error: expected[1] });
    }
  });

  it('says why fresh data is paused', async () => {
    const env = makeEnv();
    await env.STATE.put('cg:paused', '1');
    const res = await get(env);
    expect(await res.json()).toEqual({ error: 'CoinGecko data paused: monthly credits nearly used' });
  });
});

describe('governor', () => {
  it('reads the key endpoint with the key', async () => {
    const calls = mockFetch(() => ok({ monthly_call_credit: 100, current_remaining_monthly_calls: 50 }));
    await governor(makeEnv());
    expect(calls[0].url).toBe('https://pro-api.coingecko.com/api/v3/key');
    expect(new Headers(calls[0].init?.headers).get('x-cg-pro-api-key')).toBe('test-key');
  });

  it('pauses under 5% left, for 15 minutes, and resumes at 5%', async () => {
    const env = makeEnv();
    mockFetch(() => ok({ monthly_call_credit: 100, current_remaining_monthly_calls: 4 }));
    expect(await governor(env)).toEqual({ paused: true });
    expect(env.STATE.map.get('cg:paused')).toEqual({ value: '1', ttl: 900 });
    const saved = env.STATE.map.get('cg:key')!;
    expect(saved.ttl).toBe(3600);
    expect(JSON.parse(saved.value)).toMatchObject({ monthly_call_credit: 100, current_remaining_monthly_calls: 4 });

    mockFetch(() => ok({ monthly_call_credit: 100, current_remaining_monthly_calls: 5 }));
    expect(await governor(env)).toEqual({ paused: false });
    expect(env.STATE.map.has('cg:paused')).toBe(false);
  });

  it('never pauses a key without a monthly credit, and counts a missing balance as full', async () => {
    const env = makeEnv();
    mockFetch(() => ok({ current_remaining_monthly_calls: 0 }));
    expect(await governor(env)).toEqual({ paused: false });
    mockFetch(() => ok({ monthly_call_credit: 100 }));
    expect(await governor(env)).toEqual({ paused: false });
  });

  it('keeps the current state when the key endpoint fails', async () => {
    const env = makeEnv();
    mockFetch(() => new Response('', { status: 500 }));
    expect(await governor(env)).toEqual({ paused: false });
    await env.STATE.put('cg:paused', '1');
    expect(await governor(env)).toEqual({ paused: true });
    expect(env.STATE.map.has('cg:key')).toBe(false);
  });
});
