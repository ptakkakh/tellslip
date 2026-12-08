// Practice on devnet: the app's session key gets a practice coin, and later
// asks for its insiders to dump. The devnet keeper does both; this forwards
// with the shared secret and limits each install.
import type { Env } from './env';
import { HttpError, json, readJson } from './http';

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** Practice guards one install may start per day. */
export const LEASES_PER_DAY = 10;

/** Counts one use for today; the returned function gives it back. */
export async function daily(env: Env, install: string, bucket: string, max: number, now = Date.now()): Promise<() => Promise<void>> {
  const key = `day:${bucket}:${install}:${Math.floor(now / 86_400_000)}`;
  const n = Number((await env.STATE.get(key)) ?? '0');
  if (n >= max) throw new HttpError(429, 'Limit for today reached');
  await env.STATE.put(key, String(n + 1), { expirationTtl: 2 * 86_400 });
  return () => env.STATE.put(key, String(n), { expirationTtl: 2 * 86_400 });
}

/**
 * Waits before each new try while the keeper's machine starts. The keeper
 * answers a practice error with 400, so a failed connection or a 502, 503 or
 * 504 from the host means the request never reached it and is safe to send
 * again.
 */
export const WAKE_WAITS_MS = [1_500, 3_000, 4_500];
const WAKING = new Set([502, 503, 504]);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function forward(env: Env, path: string, body: object): Promise<Response> {
  if (!env.PRACTICE_URL || !env.PRACTICE_SECRET) throw new HttpError(503, 'Practice is not available');
  let res: Response | null = null;
  for (let i = 0; ; i++) {
    res = await fetch(`${env.PRACTICE_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-practice-secret': env.PRACTICE_SECRET },
      body: JSON.stringify(body),
    }).catch(() => null);
    if ((res && !WAKING.has(res.status)) || i >= WAKE_WAITS_MS.length) break;
    await pause(WAKE_WAITS_MS[i]);
  }
  if (!res) throw new HttpError(502, 'Practice keeper did not answer');
  if (!res.ok) throw new HttpError(502, 'Practice keeper refused');
  return json({ ...(await res.json() as object), cluster: 'devnet' });
}

export async function lease(env: Env, install: string, req: Request): Promise<Response> {
  const { owner } = await readJson<{ owner?: string }>(req);
  if (typeof owner !== 'string' || !BASE58.test(owner)) throw new HttpError(400, 'Bad owner');
  const giveBack = await daily(env, install, 'lease', LEASES_PER_DAY);
  // A lease the keeper never made does not count against the day.
  const out = await forward(env, '/practice/lease', { owner }).catch(async (e: unknown) => {
    await giveBack();
    throw e;
  });
  // The dump is allowed only for the coin this install leased.
  const leased = (await out.clone().json()) as { mint?: string };
  if (leased.mint) await env.STATE.put(`lease:${install}`, leased.mint, { expirationTtl: 3600 });
  return out;
}

/** `start` trips the guard; `rest`, after the sale, finishes the dump and ends the lease. */
export async function dump(env: Env, install: string, req: Request): Promise<Response> {
  const { stage } = await readJson<{ stage?: string }>(req).catch(() => ({ stage: undefined }));
  const mint = await env.STATE.get(`lease:${install}`);
  if (!mint) throw new HttpError(409, 'No practice coin leased');
  const rest = stage === 'rest';
  if (rest) await env.STATE.delete(`lease:${install}`);
  return forward(env, '/practice/dump', { mint, stage: rest ? 'rest' : 'start' });
}
