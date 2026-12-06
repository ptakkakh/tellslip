// Routing, devices, the push sender and the parts of the hooks the main hook
// tests leave out.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { devices, register, tokensOf, unregister } from '../src/devices';
import { push } from '../src/fcm';
import { b64, hmac } from '../src/http';
import worker from '../src/index';
import { call, INSTALL, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WALLET = 'Hd7Ve3mVjMXgsyBQS6TE9H3A2QYm6ci3YDdnCpUW8wLs';
const OTHER = 'G7bLabYPXjHafNcPpGAPq91WEokVUsXuQkXziiwZTgw2';
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

async function bearer(secret: string, sub: string, exp = Math.floor(Date.now() / 1000) + 3600) {
  const payload = b64.url(new TextEncoder().encode(JSON.stringify({ sub, exp })));
  return `Bearer ${payload}.${b64.url(await hmac(secret, payload))}`;
}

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

describe('routing', () => {
  it('answers health without an install id', async () => {
    const res = await call(makeEnv(), '/health', { install: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it('returns 404 for unknown paths and methods', async () => {
    expect((await call(makeEnv(), '/v1/nothing')).status).toBe(404);
    expect((await call(makeEnv(), '/v1/devices', { method: 'PUT', headers: { authorization: await bearer('test-session-secret', WALLET) } })).status).toBe(404);
  });

  it('hides unexpected errors behind a 500', async () => {
    const env = makeEnv();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    env.STATE.get = () => Promise.reject(new Error('KV down'));
    const res = await call(env, '/v1/auth/nonce');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Something went wrong on our side' });
  });

  it('runs the credit governor on the schedule', async () => {
    const env = makeEnv();
    mockFetch(() => ok({ plan: 'Analyst', monthly_call_credit: 500_000, current_remaining_monthly_calls: 400_000 }));
    await worker.scheduled({}, env);
    expect(env.STATE.map.has('cg:key')).toBe(true);
  });

  it('issues a nonce', async () => {
    const res = await call(makeEnv(), '/v1/auth/nonce');
    expect(res.status).toBe(200);
    expect(await res.json()).toHaveProperty('nonce');
  });
});

describe('devices', () => {
  it('needs a session', async () => {
    expect((await call(makeEnv(), '/v1/devices', { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it('registers, replaces and removes an install', async () => {
    const env = makeEnv();
    const auth = await bearer('test-session-secret', WALLET);
    const res = await call(env, '/v1/devices', { method: 'POST', body: JSON.stringify({ fcmToken: 'tok' }), headers: { authorization: auth } });
    expect(await res.json()).toEqual({ devices: 1 });
    expect(await tokensOf(env, WALLET)).toEqual(['tok']);

    const noToken = await call(env, '/v1/devices', { method: 'POST', body: '{}', headers: { authorization: auth } });
    expect(await noToken.json()).toEqual({ devices: 1 });
    expect(await tokensOf(env, WALLET)).toEqual([]);

    const del = await call(env, '/v1/devices', { method: 'DELETE', headers: { authorization: auth } });
    expect(await del.json()).toEqual({ ok: true });
    expect(await devices(env, WALLET)).toEqual([]);
    expect(env.STATE.map.has(`install:${INSTALL}`)).toBe(false);
  });

  it('refuses a token that is not a short string', async () => {
    const env = makeEnv();
    const auth = await bearer('test-session-secret', WALLET);
    for (const fcmToken of [42, 'x'.repeat(4097)]) {
      const res = await call(env, '/v1/devices', { method: 'POST', body: JSON.stringify({ fcmToken }), headers: { authorization: auth } });
      expect(res.status).toBe(400);
    }
  });

  it('moves an install to the wallet that signed in last', async () => {
    const env = makeEnv();
    await register(env, WALLET, INSTALL, 'a');
    await register(env, OTHER, INSTALL, 'b');
    expect(await devices(env, WALLET)).toEqual([]);
    expect(await tokensOf(env, OTHER)).toEqual(['b']);
  });

  it('keeps the five newest installs per wallet', async () => {
    const env = makeEnv();
    for (let i = 0; i < 7; i++) await register(env, WALLET, `install-${i}`, `t${i}`);
    expect(await tokensOf(env, WALLET)).toEqual(['t6', 't5', 't4', 't3', 't2']);
    expect((await register(env, WALLET, 'install-7', null)).devices).toBe(5);
  });

  it('ignores removing an install it does not know', async () => {
    const env = makeEnv();
    await unregister(env, 'unknown');
    expect(env.STATE.map.size).toBe(0);
  });
});

describe('push', () => {
  it('skips without a service account or tokens', async () => {
    const calls = mockFetch(() => ok({}));
    expect(await push(makeEnv(), ['t'], { title: 't', body: 'b', data: {} })).toBe(0);
    expect(await push(makeEnv({ FCM_SERVICE_ACCOUNT: '{}' }), [], { title: 't', body: 'b', data: {} })).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('reuses the cached access token and counts only accepted sends', async () => {
    const env = makeEnv({ FCM_SERVICE_ACCOUNT: await serviceAccount() });
    await env.STATE.put('fcm:token', 'cached');
    const calls = mockFetch((_url, init) => (String(init?.body).includes('"bad"') ? new Response('', { status: 404 }) : ok({ name: 'm' })));
    const sent = await push(env, ['good', 'bad'], { title: 'T', body: 'B', data: { type: 'sold' } });
    expect(sent).toBe(1);
    expect(calls.every((c) => !c.url.includes('oauth2'))).toBe(true);
    expect(new Headers(calls[0].init?.headers).get('authorization')).toBe('Bearer cached');
    const msg = JSON.parse(String(calls[0].init?.body)).message;
    expect(msg.android.notification).toEqual({ channel_id: 'receipts', visibility: 'PUBLIC' });
    expect(calls[0].url).toBe('https://fcm.googleapis.com/v1/projects/tellslip-test/messages:send');
  });

  it('uses the guards channel for other events', async () => {
    const env = makeEnv({ FCM_SERVICE_ACCOUNT: await serviceAccount() });
    await env.STATE.put('fcm:token', 'cached');
    const calls = mockFetch(() => ok({}));
    await push(env, ['t'], { title: 'T', body: 'B', data: { type: 'tripped' } });
    expect(JSON.parse(String(calls[0].init?.body)).message.android.notification.channel_id).toBe('guards');
  });

  it('caches a fresh token for 50 minutes and fails when Google refuses', async () => {
    const env = makeEnv({ FCM_SERVICE_ACCOUNT: await serviceAccount() });
    const calls = mockFetch((url) => (url.includes('oauth2') ? ok({ access_token: 'fresh' }) : ok({})));
    await push(env, ['t'], { title: 'T', body: 'B', data: {} });
    expect(env.STATE.map.get('fcm:token')).toEqual({ value: 'fresh', ttl: 3000 });
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    expect(form.get('assertion')?.split('.')).toHaveLength(3);

    const refused = makeEnv({ FCM_SERVICE_ACCOUNT: await serviceAccount() });
    mockFetch(() => new Response('', { status: 403 }));
    await expect(push(refused, ['t'], { title: 'T', body: 'B', data: {} })).rejects.toThrow('FCM auth failed: 403');
  });
});

describe('keeper hook, the other events', () => {
  async function send(env: ReturnType<typeof makeEnv>, event: object) {
    const body = JSON.stringify(event);
    return call(env, '/v1/hooks/keeper', { method: 'POST', install: null, body, headers: { 'x-tellslip-signature': hex(await hmac('s3cret', body)) } });
  }

  it('is unavailable without its secret', async () => {
    expect((await call(makeEnv(), '/v1/hooks/keeper', { method: 'POST', install: null, body: '{}' })).status).toBe(503);
  });

  it('names a token by its mint when it has no symbol, and pushes nothing without devices', async () => {
    const env = makeEnv({ KEEPER_HOOK_SECRET: 's3cret', FCM_SERVICE_ACCOUNT: await serviceAccount() });
    await env.STATE.put('fcm:token', 'cached');
    await register(env, WALLET, INSTALL, 'tok');
    const calls = mockFetch(() => ok({}));
    for (const type of ['tripped', 'failed']) {
      const res = await send(env, { type, owner: WALLET, mint: 'M1ntAddress', at: 'now' });
      expect(await res.json()).toEqual({ sent: 1 });
    }
    const titles = calls.map((c) => JSON.parse(String(c.init?.body)).message.notification.title);
    expect(titles).toEqual(['Selling M1nt… in a few seconds', 'M1nt…: the sale did not go through']);
    const res = await send(env, { type: 'sold', owner: OTHER, mint: 'M1ntAddress', at: 'now' });
    expect(await res.json()).toEqual({ sent: 0 });
  });

  it('refuses an unknown event type', async () => {
    const env = makeEnv({ KEEPER_HOOK_SECRET: 's3cret' });
    expect((await send(env, { type: 'other', owner: WALLET, mint: 'M', at: 'now' })).status).toBe(400);
  });
});

describe('Helius hook, the edges', () => {
  const post = (env: ReturnType<typeof makeEnv>, body: unknown, auth = 'h00k') =>
    call(env, '/v1/hooks/helius', { method: 'POST', install: null, body: JSON.stringify(body), headers: { authorization: auth } });

  it('is unavailable without its secret and refuses a wrong one', async () => {
    expect((await post(makeEnv(), [])).status).toBe(503);
    expect((await post(makeEnv({ HELIUS_WEBHOOK_SECRET: 'h00k' }), [], 'nope')).status).toBe(401);
  });

  it('skips transfers without a wallet, a mint or a registered device, and bodies that are not lists', async () => {
    const env = makeEnv({ HELIUS_WEBHOOK_SECRET: 'h00k' });
    const calls = mockFetch(() => ok({}));
    const res = await post(env, [{ tokenTransfers: [{ mint: 'M' }, { toUserAccount: WALLET }, { toUserAccount: WALLET, mint: 'M' }] }, {}]);
    expect(await res.json()).toEqual({ sent: 0 });
    expect(await (await post(env, { not: 'a list' })).json()).toEqual({ sent: 0 });
    expect(env.STATE.map.has(`seen:${WALLET}:M`)).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
