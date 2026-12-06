import type { Env } from './env';
import { HttpError } from './http';

/**
 * A soft per-install limit, counted per minute in KV. KV is eventually
 * consistent, so a burst can pass a little over; the CoinGecko governor and
 * upstream limits are the hard stop.
 */
export async function limit(env: Env, install: string, bucket: string, perMinute: number, now = Date.now()) {
  const key = `rl:${bucket}:${install}:${Math.floor(now / 60_000)}`;
  const n = Number((await env.STATE.get(key)) ?? '0');
  if (n >= perMinute) throw new HttpError(429, 'Too many requests');
  await env.STATE.put(key, String(n + 1), { expirationTtl: 120 });
}
