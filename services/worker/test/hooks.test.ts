import { afterEach, describe, expect, it, vi } from 'vitest';

import { register } from '../src/devices';
import { b64, hmac } from '../src/http';
import { call, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const OWNER = 'Hd7Ve3mVjMXgsyBQS6TE9H3A2QYm6ci3YDdnCpUW8wLs';
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

async function serviceAccount() {
  const keys = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const pkcs8 = new Uint8Array((await crypto.subtle.exportKey('pkcs8', keys.privateKey)) as ArrayBuffer);
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64.encode(pkcs8)}\n-----END PRIVATE KEY-----\n`;
  return JSON.stringify({ client_email: 'push@tellslip.iam.gserviceaccount.com', private_key: pem, project_id: 'tellslip-test' });
}

describe('keeper hook', () => {
  it('needs the shared secret', async () => {
    const env = makeEnv({ KEEPER_HOOK_SECRET: 's3cret' });
    const res = await call(env, '/v1/hooks/keeper', { method: 'POST', install: null, body: '{}', headers: { 'x-tellslip-signature': '00' } });
    expect(res.status).toBe(401);
  });

  it('pushes the receipt to the owner\'s devices', async () => {
    const env = makeEnv({ KEEPER_HOOK_SECRET: 's3cret', FCM_SERVICE_ACCOUNT: await serviceAccount() });
    await register(env, OWNER, '3f1c2b6a-8d4e-4c1a-9b2f-0a1b2c3d4e5f', 'fcm-token-1');
    const calls = mockFetch((url) => (url.includes('oauth2') ? ok({ access_token: 'at' }) : ok({ name: 'm1' })));
    const body = JSON.stringify({ type: 'sold', owner: OWNER, mint: 'M1nt', symbol: 'DOG', amount: '100000', proceeds: '0.093', quote: 'SOL', at: '2026-12-06T12:00:00Z' });
    const res = await call(env, '/v1/hooks/keeper', {
      method: 'POST',
      install: null,
      body,
      headers: { 'x-tellslip-signature': hex(await hmac('s3cret', body)) },
    });
    expect(await res.json()).toEqual({ sent: 1 });
    const send = calls.find((c) => c.url.includes('fcm.googleapis.com'))!;
    const msg = JSON.parse(String(send.init?.body)).message;
    expect(msg.token).toBe('fcm-token-1');
    expect(msg.notification.title).toBe('You are out of DOG');
    expect(msg.android.notification.visibility).toBe('PUBLIC');
  });
});

describe('Helius hook', () => {
  it('asks to guard a new token once, and never for SOL', async () => {
    const env = makeEnv({ HELIUS_WEBHOOK_SECRET: 'h00k', FCM_SERVICE_ACCOUNT: await serviceAccount() });
    await register(env, OWNER, '3f1c2b6a-8d4e-4c1a-9b2f-0a1b2c3d4e5f', 'fcm-token-1');
    mockFetch((url) => (url.includes('oauth2') ? ok({ access_token: 'at' }) : ok({ name: 'm1' })));
    const txs = [{ signature: 's', tokenTransfers: [
      { toUserAccount: OWNER, mint: 'So11111111111111111111111111111111111111112' },
      { toUserAccount: OWNER, mint: 'NewMint1111111111111111111111111111111111' },
    ] }];
    const post = () => call(env, '/v1/hooks/helius', { method: 'POST', install: null, headers: { authorization: 'h00k' }, body: JSON.stringify(txs) });
    expect(await (await post()).json()).toEqual({ sent: 1 });
    expect(await (await post()).json()).toEqual({ sent: 0 });
    const bad = await call(env, '/v1/hooks/helius', { method: 'POST', install: null, headers: { authorization: 'nope' }, body: '[]' });
    expect(bad.status).toBe(401);
  });
});
