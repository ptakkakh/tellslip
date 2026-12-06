import { getAddressDecoder } from '@solana/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { b64, hmac } from '../src/http';
import { call, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => vi.unstubAllGlobals());

async function wallet() {
  const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  return { keys, address: getAddressDecoder().decode(raw) };
}

function message(domain: string, address: string, nonce: string, issuedAt: string) {
  return [
    `${domain} wants you to sign in with your Solana account:`,
    address,
    '',
    'Sign in to Tellslip.',
    '',
    `URI: https://${domain}`,
    'Version: 1',
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
  ].join('\n');
}

describe('sign in with Solana', () => {
  let env: ReturnType<typeof makeEnv>;
  beforeEach(() => {
    env = makeEnv();
    // The SGT lookup: a wallet with no Token-2022 accounts.
    mockFetch(() => ok({ jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: [] } }));
  });

  async function signIn(opts: { domain?: string; tamper?: boolean; reuse?: string } = {}) {
    const w = await wallet();
    const n = opts.reuse ?? ((await (await call(env, '/v1/auth/nonce')).json()) as { nonce: string }).nonce;
    const text = new TextEncoder().encode(message(opts.domain ?? 'tellslip.app', w.address, n, new Date().toISOString()));
    const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', w.keys.privateKey, text));
    if (opts.tamper) sig[0] ^= 1;
    const res = await call(env, '/v1/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ address: w.address, signedMessage: b64.encode(text), signature: b64.encode(sig) }),
    });
    return { res, nonce: n, address: w.address };
  }

  it('issues a session for a valid signature, once per nonce', async () => {
    const { res, nonce, address } = await signIn();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; address: string; seeker: boolean };
    expect(body.address).toBe(address);
    expect(body.seeker).toBe(false);
    const again = await signIn({ reuse: nonce });
    expect(again.res.status).toBe(401);

    const devices = await call(env, '/v1/devices', {
      method: 'POST',
      headers: { authorization: `Bearer ${body.token}` },
      body: JSON.stringify({ fcmToken: 'fcm-1' }),
    });
    expect(devices.status).toBe(200);
  });

  it('refuses a bad signature or another domain', async () => {
    expect((await signIn({ tamper: true })).res.status).toBe(401);
    expect((await signIn({ domain: 'evil.example' })).res.status).toBe(401);
  });

  it('refuses a forged or expired session', async () => {
    const forged = await call(env, '/v1/devices', { method: 'POST', headers: { authorization: 'Bearer abc.def' }, body: '{}' });
    expect(forged.status).toBe(401);
    const payload = b64.url(new TextEncoder().encode(JSON.stringify({ sub: 'x', exp: 1 })));
    const token = `${payload}.${b64.url(await hmac('test-session-secret', payload))}`;
    const expired = await call(env, '/v1/devices', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{}' });
    expect(expired.status).toBe(401);
  });
});
