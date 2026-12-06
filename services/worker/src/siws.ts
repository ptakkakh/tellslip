// Sign In With Solana: a one-time nonce, the wallet's signature over the
// SIWS message, then a session token the app sends as a bearer token. The
// Worker also checks for a Seeker Genesis Token, which the app shows and the
// beta counts; it unlocks nothing.
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token';
import { address, createSolanaRpc, getAddressEncoder, isAddress } from '@solana/kit';

import type { Env } from './env';
import { b64, hmac, HttpError, same } from './http';

const NONCE_TTL = 600;
const SESSION_TTL = 7 * 24 * 3600;

export async function nonce(env: Env, now = new Date()) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const value = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.STATE.put(`nonce:${value}`, '1', { expirationTtl: NONCE_TTL });
  return {
    domain: env.SIWS_DOMAIN,
    nonce: value,
    issuedAt: now.toISOString(),
    expirationTime: new Date(now.getTime() + NONCE_TTL * 1000).toISOString(),
    statement: 'Sign in to Tellslip. This signs no transaction and moves nothing.',
  };
}

/** The fields of a SIWS message the Worker checks. */
export function parseMessage(text: string) {
  const lines = text.split('\n');
  const head = lines[0]?.match(/^(.+) wants you to sign in with your Solana account:$/);
  if (!head) throw new HttpError(400, 'Not a sign-in message');
  const field = (name: string) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);
  return {
    domain: head[1],
    address: lines[1] ?? '',
    nonce: field('Nonce'),
    issuedAt: field('Issued At'),
    expirationTime: field('Expiration Time'),
  };
}

export async function verify(
  env: Env,
  body: { address: string; signedMessage: string; signature: string },
  now = Date.now(),
): Promise<{ token: string; address: string; expiresAt: string; seeker: boolean }> {
  if (!isAddress(body.address)) throw new HttpError(400, 'Bad address');
  const message = b64.decode(body.signedMessage);
  const signature = b64.decode(body.signature);
  const m = parseMessage(new TextDecoder().decode(message));
  if (m.domain !== env.SIWS_DOMAIN) throw new HttpError(401, 'Wrong domain');
  if (m.address !== body.address) throw new HttpError(401, 'Message is for another address');
  if (!m.issuedAt || Math.abs(now - Date.parse(m.issuedAt)) > NONCE_TTL * 1000) throw new HttpError(401, 'Message too old');
  if (m.expirationTime && Date.parse(m.expirationTime) < now) throw new HttpError(401, 'Message expired');
  if (!m.nonce || !(await env.STATE.get(`nonce:${m.nonce}`))) throw new HttpError(401, 'Unknown or used nonce');

  const key = await crypto.subtle.importKey(
    'raw',
    getAddressEncoder().encode(address(body.address)) as Uint8Array<ArrayBuffer>,
    { name: 'Ed25519' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify('Ed25519', key, signature as Uint8Array<ArrayBuffer>, message as Uint8Array<ArrayBuffer>);
  if (!ok) throw new HttpError(401, 'Bad signature');
  await env.STATE.delete(`nonce:${m.nonce}`);

  const exp = Math.floor(now / 1000) + SESSION_TTL;
  const payload = b64.url(new TextEncoder().encode(JSON.stringify({ sub: body.address, exp })));
  const token = `${payload}.${b64.url(await hmac(env.SESSION_SECRET, payload))}`;
  return { token, address: body.address, expiresAt: new Date(exp * 1000).toISOString(), seeker: await hasSgt(env, body.address) };
}

async function hasSgt(env: Env, owner: string): Promise<boolean> {
  try {
    const rpc = createSolanaRpc(env.RPC_MAINNET);
    return (await getSeekerGenesisTokens(rpc, address(owner))).length > 0;
  } catch {
    return false;
  }
}

/** The wallet behind a bearer token, or a 401. */
export async function session(env: Env, req: Request, now = Date.now()): Promise<string> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const [payload, mac] = token.split('.');
  if (!payload || !mac || !same(mac, b64.url(await hmac(env.SESSION_SECRET, payload)))) throw new HttpError(401, 'Sign in again');
  const { sub, exp } = JSON.parse(new TextDecoder().decode(b64.decode(payload))) as { sub: string; exp: number };
  if (exp * 1000 < now) throw new HttpError(401, 'Session expired');
  return sub;
}
