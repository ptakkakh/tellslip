import type { Env } from './env';
import { HttpError } from './http';

const BINDING = { cg: 'RATE_CG', rpc: 'RATE_RPC', auth: 'RATE_AUTH', practice: 'RATE_PRACTICE', sheet: 'RATE_SHEET' } as const;
export type Bucket = keyof typeof BINDING;

/**
 * A soft per-install limit per minute. Deployed, Cloudflare's rate limiting
 * binding counts it: the app reads the chain every few seconds, and a KV write
 * per request would use up the free plan's daily writes within hours. Without
 * the binding, KV counts; a KV write that fails lets the request through,
 * since a full quota must not take every route down. The CoinGecko governor
 * and upstream limits are the hard stop.
 */
export async function limit(env: Env, install: string, bucket: Bucket, perMinute: number, now = Date.now()) {
  const edge = env[BINDING[bucket]];
  if (edge) {
    if (!(await edge.limit({ key: install })).success) throw new HttpError(429, 'Too many requests');
    return;
  }
  const key = `rl:${bucket}:${install}:${Math.floor(now / 60_000)}`;
  const n = Number((await env.STATE.get(key)) ?? '0');
  if (n >= perMinute) throw new HttpError(429, 'Too many requests');
  await env.STATE.put(key, String(n + 1), { expirationTtl: 120 }).catch(() => undefined);
}
