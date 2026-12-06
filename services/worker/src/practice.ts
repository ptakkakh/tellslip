// Practice on devnet: the app's session key gets a practice coin, and later
// asks for its insiders to dump. The devnet keeper does both; this forwards
// with the shared secret and limits each install.
import type { Env } from './env';
import { HttpError, json, readJson } from './http';

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** Practice guards one install may start per day. */
export const LEASES_PER_DAY = 10;

async function daily(env: Env, install: string, bucket: string, max: number, now = Date.now()) {
  const key = `day:${bucket}:${install}:${Math.floor(now / 86_400_000)}`;
  const n = Number((await env.STATE.get(key)) ?? '0');
  if (n >= max) throw new HttpError(429, 'Practice limit for today reached');
  await env.STATE.put(key, String(n + 1), { expirationTtl: 2 * 86_400 });
}

async function forward(env: Env, path: string, body: object): Promise<Response> {
  if (!env.PRACTICE_URL || !env.PRACTICE_SECRET) throw new HttpError(503, 'Practice is not available');
  const res = await fetch(`${env.PRACTICE_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-practice-secret': env.PRACTICE_SECRET },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new HttpError(502, 'Practice keeper refused');
  return json({ ...(await res.json() as object), cluster: 'devnet' });
}

export async function lease(env: Env, install: string, req: Request): Promise<Response> {
  const { owner } = await readJson<{ owner?: string }>(req);
  if (typeof owner !== 'string' || !BASE58.test(owner)) throw new HttpError(400, 'Bad owner');
  await daily(env, install, 'lease', LEASES_PER_DAY);
  // The dump is allowed only for the coin this install leased.
  const out = await forward(env, '/practice/lease', { owner });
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
