// Every refusal of the sign-in check, with its message, and the session token.
import { getAddressDecoder } from '@solana/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { b64, hmac, HttpError } from '../src/http';
import { nonce, parseMessage, session, verify } from '../src/siws';
import { makeEnv, mockFetch, ok } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const NOW = Date.parse('2026-12-06T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

async function wallet() {
  const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  return { keys, address: getAddressDecoder().decode(raw) };
}

type Fields = { domain?: string; address?: string; nonce?: string | null; issuedAt?: string | null; expirationTime?: string };

function text(f: Required<Pick<Fields, 'address'>> & Fields) {
  const lines = [`${f.domain ?? 'tellslip.app'} wants you to sign in with your Solana account:`, f.address, '', 'Sign in to Tellslip.', ''];
  if (f.nonce !== null) lines.push(`Nonce: ${f.nonce ?? 'n1'}`);
  if (f.issuedAt !== null) lines.push(`Issued At: ${f.issuedAt ?? iso(NOW)}`);
  if (f.expirationTime) lines.push(`Expiration Time: ${f.expirationTime}`);
  return lines.join('\n');
}

async function attempt(env: ReturnType<typeof makeEnv>, f: Fields = {}, opts: { bodyAddress?: string; now?: number } = {}) {
  const w = await wallet();
  const bytes = new TextEncoder().encode(text({ ...f, address: f.address ?? w.address }));
  const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', w.keys.privateKey, bytes));
  try {
    return await verify(env, { address: opts.bodyAddress ?? w.address, signedMessage: b64.encode(bytes), signature: b64.encode(sig) }, opts.now ?? NOW);
  } catch (e) {
    if (e instanceof HttpError) return `${e.status} ${e.message}`;
    throw e;
  }
}

describe('nonce', () => {
  it('is 32 hex characters, stored for 10 minutes, and comes with the message fields', async () => {
    const env = makeEnv();
    const n = await nonce(env, new Date(NOW));
    expect(n.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(env.STATE.map.get(`nonce:${n.nonce}`)).toEqual({ value: '1', ttl: 600 });
    expect(n).toMatchObject({
      domain: 'tellslip.app',
      issuedAt: iso(NOW),
      expirationTime: iso(NOW + 600_000),
      statement: 'Sign in to Tellslip. This signs no transaction and moves nothing.',
    });
    expect((await nonce(env)).nonce).not.toBe(n.nonce);
  });
});

describe('parseMessage', () => {
  it('reads the domain, address and fields', () => {
    const m = parseMessage(text({ address: 'Addr', nonce: 'abc', expirationTime: 'later' }));
    expect(m).toEqual({ domain: 'tellslip.app', address: 'Addr', nonce: 'abc', issuedAt: iso(NOW), expirationTime: 'later' });
  });

  it('needs the exact first line', () => {
    for (const first of ['', 'x tellslip.app wants you to sign in with your Solana account: now', 'tellslip.app wants you to sign in']) {
      expect(() => parseMessage(`${first}\nAddr`)).toThrow('Not a sign-in message');
    }
    expect(parseMessage('tellslip.app wants you to sign in with your Solana account:').address).toBe('');
  });
});

describe('verify', () => {
  let env: ReturnType<typeof makeEnv>;
  beforeEach(async () => {
    env = makeEnv();
    await env.STATE.put('nonce:n1', '1');
    mockFetch(() => ok({ jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: [] } }));
  });

  it('issues a 7-day session and spends the nonce', async () => {
    const r = await attempt(env);
    expect(typeof r).toBe('object');
    const s = r as { token: string; address: string; expiresAt: string; seeker: boolean };
    expect(s.expiresAt).toBe(iso(Math.floor(NOW / 1000) * 1000 + 7 * 24 * 3600 * 1000));
    expect(s.seeker).toBe(false);
    expect(env.STATE.map.has('nonce:n1')).toBe(false);
    const req = new Request('https://w.test', { headers: { authorization: `Bearer ${s.token}` } });
    expect(await session(env, req, NOW)).toBe(s.address);
  });

  it('refuses a malformed address', async () => {
    expect(await attempt(env, {}, { bodyAddress: 'nope' })).toBe('400 Bad address');
  });

  it('refuses another domain and another address', async () => {
    expect(await attempt(env, { domain: 'evil.example' })).toBe('401 Wrong domain');
    expect(await attempt(env, { address: 'G7bLabYPXjHafNcPpGAPq91WEokVUsXuQkXziiwZTgw2' })).toBe('401 Message is for another address');
  });

  it('accepts a message issued up to 10 minutes away from now, either way', async () => {
    expect(typeof (await attempt(env, { issuedAt: iso(NOW - 600_000) }))).toBe('object');
    await env.STATE.put('nonce:n1', '1');
    expect(typeof (await attempt(env, { issuedAt: iso(NOW + 600_000) }))).toBe('object');
  });

  it('refuses a message without a time or older than 10 minutes', async () => {
    expect(await attempt(env, { issuedAt: null })).toBe('401 Message too old');
    expect(await attempt(env, { issuedAt: iso(NOW - 600_001) })).toBe('401 Message too old');
    expect(await attempt(env, { issuedAt: iso(NOW + 600_001) })).toBe('401 Message too old');
  });

  it('refuses an expired message and accepts one expiring now', async () => {
    expect(await attempt(env, { expirationTime: iso(NOW - 1) })).toBe('401 Message expired');
    expect(typeof (await attempt(env, { expirationTime: iso(NOW) }))).toBe('object');
  });

  it('refuses a missing or unknown nonce', async () => {
    expect(await attempt(env, { nonce: null })).toBe('401 Unknown or used nonce');
    expect(await attempt(env, { nonce: 'n2' })).toBe('401 Unknown or used nonce');
  });

  it('refuses a signature by another key', async () => {
    const other = await wallet();
    const w = await wallet();
    const bytes = new TextEncoder().encode(text({ address: w.address }));
    const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', other.keys.privateKey, bytes));
    await expect(verify(env, { address: w.address, signedMessage: b64.encode(bytes), signature: b64.encode(sig) }, NOW)).rejects.toThrow('Bad signature');
    expect(env.STATE.map.has('nonce:n1')).toBe(true);
  });

  it('reports a Seeker Genesis Token holder, and none when the lookup fails', async () => {
    vi.doMock('@solana-mobile/skr-genesis-token', () => ({ getSeekerGenesisTokens: async () => [{ mint: 'sgt' }] }));
    vi.resetModules();
    const fresh = await import('../src/siws');
    const w = await wallet();
    const bytes = new TextEncoder().encode(text({ address: w.address }));
    const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', w.keys.privateKey, bytes));
    const body = { address: w.address, signedMessage: b64.encode(bytes), signature: b64.encode(sig) };
    expect((await fresh.verify(env, body, NOW)).seeker).toBe(true);

    vi.doMock('@solana-mobile/skr-genesis-token', () => ({ getSeekerGenesisTokens: async () => Promise.reject(new Error('rpc down')) }));
    vi.resetModules();
    const failing = await import('../src/siws');
    await env.STATE.put('nonce:n1', '1');
    expect((await failing.verify(env, body, NOW)).seeker).toBe(false);
    vi.doUnmock('@solana-mobile/skr-genesis-token');
    vi.resetModules();
  });
});

describe('session', () => {
  const env = makeEnv();
  const token = async (sub: string, exp: number) => {
    const payload = b64.url(new TextEncoder().encode(JSON.stringify({ sub, exp })));
    return `${payload}.${b64.url(await hmac('test-session-secret', payload))}`;
  };
  const req = (auth?: string) => new Request('https://w.test', { headers: auth ? { authorization: auth } : {} });

  it('reads the bearer token only after the "Bearer " prefix', async () => {
    const t = await token('W', NOW / 1000 + 10);
    expect(await session(env, req(`Bearer ${t}`), NOW)).toBe('W');
    await expect(session(env, req(`xBearer ${t}`), NOW)).rejects.toThrow('Sign in again');
  });

  it('refuses no token, a token without a mac and a wrong mac', async () => {
    await expect(session(env, req(), NOW)).rejects.toThrow('Sign in again');
    await expect(session(env, req('Bearer abc'), NOW)).rejects.toThrow('Sign in again');
    const t = await token('W', NOW / 1000 + 10);
    await expect(session(env, req(`Bearer ${t}x`), NOW)).rejects.toThrow('Sign in again');
  });

  it('accepts a token until its second of expiry, then refuses it', async () => {
    const exp = NOW / 1000;
    expect(await session(env, req(`Bearer ${await token('W', exp)}`), NOW)).toBe('W');
    await expect(session(env, req(`Bearer ${await token('W', exp)}`), NOW + 1)).rejects.toThrow('Session expired');
  });
});
