// CoinGecko proxy (docs/coingecko.md). Only the listed on-chain paths, only
// for network `solana`, each with checked query parameters. Responses are
// cached in KV well under the 24-hour limit and always carry their time.
import type { Env } from './env';
import { HttpError, json } from './http';

const B58 = '[1-9A-HJ-NP-Za-km-z]{32,44}';
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const INT = (max: number) => (v: string) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= max;
const NUM = (v: string) => /^\d+(\.\d+)?$/.test(v);
const re = (r: RegExp) => (v: string) => r.test(v);

type Route = {
  name: string;
  path: RegExp;
  query: Record<string, (v: string) => boolean>;
  required?: string[];
  /** Seconds in KV: at least 60 (the KV minimum), far under 24 hours. */
  ttl: number;
};

const ROUTES: Route[] = [
  { name: 'token_info', path: new RegExp(`^onchain/networks/solana/tokens/${B58}/info$`), query: {}, ttl: 300 },
  {
    name: 'top_holders',
    path: new RegExp(`^onchain/networks/solana/tokens/${B58}/top_holders$`),
    query: { holders: INT(40), include_pnl_details: re(/^(true|false)$/) },
    ttl: 60,
  },
  {
    name: 'wallet_transfers',
    path: new RegExp(`^onchain/networks/solana/wallets/${B58}/transfers$`),
    query: {
      token: re(new RegExp(`^${B58}$`)),
      from: re(ISO),
      to: re(ISO),
      direction: re(/^(in|out)$/),
      per_page: INT(300),
      cursor: re(/^[A-Za-z0-9_=-]{1,200}$/),
    },
    ttl: 60,
  },
  {
    name: 'wallet_balances',
    path: new RegExp(`^onchain/wallets/${B58}/balances$`),
    query: {
      networks: re(/^solana$/),
      token_type: re(/^(native|non_native)$/),
      value_usd_min: NUM,
      reserve_in_usd_min: NUM,
      page: INT(20),
      per_page: INT(100),
    },
    required: ['networks'],
    ttl: 60,
  },
  {
    name: 'megafilter',
    path: /^onchain\/pools\/megafilter$/,
    query: {
      networks: re(/^solana$/),
      dexes: re(/^[a-z0-9_-]+(,[a-z0-9_-]+){0,4}$/),
      sort: re(/^[a-z0-9_]{1,40}$/),
      page: INT(10),
      reserve_in_usd_min: NUM,
      pool_created_hour_max: NUM,
      include: re(/^(base_token|quote_token|dex)(,(base_token|quote_token|dex)){0,2}$/),
    },
    required: ['networks'],
    ttl: 60,
  },
  {
    name: 'pool',
    path: new RegExp(`^onchain/networks/solana/pools/${B58}$`),
    query: { include: re(/^(base_token|quote_token|dex)(,(base_token|quote_token|dex)){0,2}$/) },
    ttl: 60,
  },
  {
    name: 'token_price',
    path: new RegExp(`^onchain/simple/networks/solana/token_price/${B58}(,${B58}){0,29}$`),
    query: { include_24hr_price_change: re(/^(true|false)$/), include_market_cap: re(/^(true|false)$/) },
    ttl: 60,
  },
];

export const ATTRIBUTION = 'Data by CoinGecko API. On-chain data provided by GeckoTerminal.';

/** The route and the canonical query string, or an error the app can show. */
export function check(path: string, params: URLSearchParams): { route: Route; query: string } {
  const route = ROUTES.find((r) => r.path.test(path));
  if (!route) throw new HttpError(404, 'Not an allowed CoinGecko path');
  const keys = [...new Set(params.keys())].sort();
  for (const k of keys) {
    const v = params.getAll(k);
    const ok = route.query[k];
    if (!ok || v.length !== 1 || !ok(v[0])) throw new HttpError(400, `Query parameter not allowed: ${k}`);
  }
  for (const k of route.required ?? []) if (!params.has(k)) throw new HttpError(400, `Missing ${k}`);
  return { route, query: keys.map((k) => `${k}=${encodeURIComponent(params.get(k)!)}`).join('&') };
}

type Entry = { data: unknown; fetched_at: string };

export async function proxy(env: Env, path: string, params: URLSearchParams): Promise<Response> {
  const { route, query } = check(path, params);
  const key = `cg:${path}?${query}`;
  const cached = await env.CACHE.get(key);
  if (cached) return json({ ...(JSON.parse(cached) as Entry), cached: true, attribution: ATTRIBUTION });

  if (await env.STATE.get('cg:paused')) throw new HttpError(503, 'CoinGecko data paused: monthly credits nearly used');
  const res = await fetch(`${env.CG_BASE}/${path}${query ? `?${query}` : ''}`, {
    headers: { 'x-cg-pro-api-key': env.COINGECKO_API_KEY, accept: 'application/json' },
  });
  if (res.status === 404) throw new HttpError(404, 'CoinGecko has no data for this yet');
  if (res.status === 429) throw new HttpError(503, 'CoinGecko is busy, try again in a minute');
  if (!res.ok) throw new HttpError(502, `CoinGecko answered ${res.status}`);
  const entry: Entry = { data: await res.json(), fetched_at: new Date().toISOString() };
  await env.CACHE.put(key, JSON.stringify(entry), { expirationTtl: route.ttl });
  return json({ ...entry, cached: false, attribution: ATTRIBUTION });
}

/**
 * Runs from the cron trigger: reads the key's usage and pauses fresh calls
 * when under 5% of the monthly credits remain. Cached data is still served.
 */
export async function governor(env: Env): Promise<{ paused: boolean }> {
  const res = await fetch(`${env.CG_BASE}/key`, { headers: { 'x-cg-pro-api-key': env.COINGECKO_API_KEY } });
  if (!res.ok) return { paused: Boolean(await env.STATE.get('cg:paused')) };
  const k = (await res.json()) as { monthly_call_credit?: number; current_remaining_monthly_calls?: number };
  const credit = k.monthly_call_credit ?? 0;
  const left = k.current_remaining_monthly_calls ?? credit;
  const paused = credit > 0 && left < credit * 0.05;
  if (paused) await env.STATE.put('cg:paused', '1', { expirationTtl: 900 });
  else await env.STATE.delete('cg:paused');
  await env.STATE.put('cg:key', JSON.stringify({ ...k, checked_at: new Date().toISOString() }), { expirationTtl: 3600 });
  return { paused };
}
