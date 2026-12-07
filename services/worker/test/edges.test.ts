// The smaller pieces, one refusal and one stored value at a time: HTTP
// helpers, per-install limits, practice forwarding, hooks, routes and the push
// sender's token request.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { register, unregister, devices } from '../src/devices';
import { push } from '../src/fcm';
import { b64, hmac, HttpError, installId, json, readJson, same } from '../src/http';
import { limit } from '../src/limits';
import { call, INSTALL, makeEnv, mockFetch, ok } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const WALLET = 'Hd7Ve3mVjMXgsyBQS6TE9H3A2QYm6ci3YDdnCpUW8wLs';
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof HttpError) return `${e.status} ${e.message}`;
    throw e;
  }
  return 'ok';
};

describe('http helpers', () => {
  it('json: status, body and no caching, extra headers merged', async () => {
    const r = json({ a: 1 }, 201, { 'x-extra': 'y' });
    expect(r.status).toBe(201);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-extra')).toBe('y');
    expect(await r.json()).toEqual({ a: 1 });
  });

  it('installId: a version-4 UUID, any case, nothing around it', () => {
    const req = (id?: string) => new Request('https://w.test', { headers: id ? { 'x-install-id': id } : {} });
    expect(installId(req(INSTALL.toUpperCase()))).toBe(INSTALL);
    for (const bad of [undefined, 'x', `x${INSTALL}`, `${INSTALL}x`, INSTALL.replace('-4c1a', '-5c1a'), INSTALL.replace('-9b2f', '-7b2f')]) {
      expect(() => installId(req(bad))).toThrow('Missing install id');
    }
  });

  it('readJson: a size limit, inclusive, and a clear error for bad JSON', async () => {
    const req = (body: string) => new Request('https://w.test', { method: 'POST', body });
    expect(await readJson(req('{"a":1}'), 7)).toEqual({ a: 1 });
    expect(await fail(readJson(req('{"a":1}'), 6))).toBe('413 Body too large');
    expect(await fail(readJson(req('{'), 10))).toBe('400 Body is not JSON');
  });

  it('b64: standard and URL-safe forms round-trip, padding removed', () => {
    const bytes = Uint8Array.from([251, 255, 191, 0]);
    expect(b64.encode(bytes)).toBe('+/+/AA==');
    expect(b64.url(bytes)).toBe('-_-_AA');
    expect(b64.decode('-_-_AA')).toEqual(bytes);
    expect(b64.decode('+/+/AA==')).toEqual(bytes);
  });

  it('hmac: SHA-256 as in RFC 4231 case 2', async () => {
    expect(hex(await hmac('Jefe', 'what do ya want for nothing?'))).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  });

  it('same: equal strings only, lengths first', () => {
    expect(same('abc', 'abc')).toBe(true);
    expect(same('abc', 'abd')).toBe(false);
    expect(same('abc', 'ab')).toBe(false);
    expect(same('ab', 'abc')).toBe(false);
    expect(same('', '')).toBe(true);
  });
});

describe('limit', () => {
  it('lets a request through when KV refuses the write', async () => {
    const env = makeEnv();
    env.STATE.put = () => Promise.reject(new Error('KV put() limit exceeded for the day.'));
    await limit(env, 'i', 'rpc', 2, 0);
    expect((await call(env, '/health')).status).toBe(200);
  });

  it('counts at the edge when the binding is there, with no KV write', async () => {
    const env = makeEnv();
    const keys: string[] = [];
    let left = 2;
    env.RATE_RPC = { limit: async ({ key }) => (keys.push(key), { success: left-- > 0 }) };
    await limit(env, 'i', 'rpc', 120);
    await limit(env, 'i', 'rpc', 120);
    expect(await fail(limit(env, 'i', 'rpc', 120))).toBe('429 Too many requests');
    expect(keys).toEqual(['i', 'i', 'i']);
    expect(env.STATE.map.size).toBe(0);
    // Another bucket without its binding still counts in KV.
    await limit(env, 'i', 'cg', 60, 0);
    expect(env.STATE.map.get('rl:cg:i:0')).toEqual({ value: '1', ttl: 120 });
  });

  it('counts per install, bucket and minute, kept 2 minutes', async () => {
    const env = makeEnv();
    const now = 120_000;
    await limit(env, 'i', 'cg', 2, now);
    expect(env.STATE.map.get('rl:cg:i:2')).toEqual({ value: '1', ttl: 120 });
    await limit(env, 'i', 'cg', 2, now);
    expect(await fail(limit(env, 'i', 'cg', 2, now))).toBe('429 Too many requests');
    await limit(env, 'i', 'cg', 2, now + 60_000);
    await limit(env, 'j', 'cg', 2, now);
    await limit(env, 'i', 'rpc', 2, now);
  });

  it('applies each route\'s own bucket and size', async () => {
    const env = makeEnv({ PRACTICE_URL: 'https://k.test', PRACTICE_SECRET: 's' });
    mockFetch(() => ok({ jsonrpc: '2.0', id: 1, result: 1 }));
    vi.useFakeTimers({ now: 0, toFake: ['Date'] });
    const rpc = { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot' }) };
    for (let i = 0; i < 120; i++) expect((await call(env, '/v1/rpc/devnet', rpc)).status).toBe(200);
    expect((await call(env, '/v1/rpc/devnet', rpc)).status).toBe(429);
    for (let i = 0; i < 10; i++) await call(env, '/v1/auth/nonce');
    expect((await call(env, '/v1/auth/nonce')).status).toBe(429);
    expect((await call(env, '/v1/auth/verify', { method: 'POST', body: '{}' })).status).toBe(429);
    for (let i = 0; i < 5; i++) await call(env, '/v1/practice/dump', { method: 'POST', body: '{}' });
    expect((await call(env, '/v1/practice/lease', { method: 'POST', body: '{}' })).status).toBe(429);
    expect([...env.STATE.map.keys()].filter((k) => k.startsWith('rl:')).sort()).toEqual([
      `rl:auth:${INSTALL}:0`,
      `rl:practice:${INSTALL}:0`,
      `rl:rpc:${INSTALL}:0`,
    ]);
    for (let i = 0; i < 60; i++) await call(env, '/v1/cg/onchain/pools/megafilter?networks=solana');
    expect((await call(env, '/v1/cg/onchain/pools/megafilter?networks=solana')).status).toBe(429);
  });

  it('routes only the listed methods', async () => {
    const env = makeEnv({ KEEPER_HOOK_SECRET: 's', HELIUS_WEBHOOK_SECRET: 'h' });
    mockFetch(() => ok({}));
    for (const [method, path] of [
      ['GET', '/v1/hooks/keeper'],
      ['GET', '/v1/hooks/helius'],
      ['POST', '/v1/cg/onchain/pools/megafilter'],
      ['GET', '/v1/rpc/devnet'],
      ['POST', '/v1/auth/nonce'],
      ['GET', '/v1/auth/verify'],
      ['GET', '/v1/practice/lease'],
      ['GET', '/v1/practice/dump'],
    ]) {
      const res = await call(env, path, { method, body: method === 'POST' ? '{}' : undefined });
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(await res.json()).toEqual({ error: 'Not found' });
    }
  });

  it('logs unexpected errors', async () => {
    const env = makeEnv();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = new Error('KV down');
    env.STATE.get = () => Promise.reject(boom);
    await call(env, '/v1/auth/nonce');
    expect(log).toHaveBeenCalledWith(boom);
    log.mockRestore();
  });

  it('accepts a 4096-character push token and names the problem otherwise', async () => {
    const env = makeEnv();
    const payload = b64.url(new TextEncoder().encode(JSON.stringify({ sub: WALLET, exp: Date.now() / 1000 + 60 })));
    const auth = `Bearer ${payload}.${b64.url(await hmac('test-session-secret', payload))}`;
    const post = (fcmToken: unknown) => call(env, '/v1/devices', { method: 'POST', body: JSON.stringify({ fcmToken }), headers: { authorization: auth } });
    expect((await post('x'.repeat(4096))).status).toBe(200);
    expect(await (await post('x'.repeat(4097))).json()).toEqual({ error: 'Bad token' });
  });
});

describe('practice forwarding', () => {
  const env = () => makeEnv({ PRACTICE_URL: 'https://keeper.test', PRACTICE_SECRET: 's3cret' });
  const OWNER = 'G7bLabYPXjHafNcPpGAPq91WEokVUsXuQkXziiwZTgw2';
  const lease = (e: ReturnType<typeof env>, owner: unknown) => call(e, '/v1/practice/lease', { method: 'POST', body: JSON.stringify({ owner }) });

  it('posts JSON with the secret to the keeper and counts the day per install for 2 days', async () => {
    const e = env();
    const calls = mockFetch(() => ok({ mint: 'M' }));
    vi.useFakeTimers({ now: 86_400_000 * 3 + 5, toFake: ['Date'] });
    await lease(e, OWNER);
    expect(calls[0].url).toBe('https://keeper.test/practice/lease');
    expect(calls[0].init?.method).toBe('POST');
    const h = new Headers(calls[0].init?.headers);
    expect(h.get('content-type')).toBe('application/json');
    expect(h.get('x-practice-secret')).toBe('s3cret');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ owner: OWNER });
    expect(e.STATE.map.get(`day:lease:${INSTALL}:3`)).toEqual({ value: '1', ttl: 172_800 });
    expect(e.STATE.map.get(`lease:${INSTALL}`)).toEqual({ value: 'M', ttl: 3600 });
  });

  it('stores no lease when the keeper names no coin', async () => {
    const e = env();
    mockFetch(() => ok({}));
    await lease(e, OWNER);
    expect(e.STATE.map.has(`lease:${INSTALL}`)).toBe(false);
  });

  it('says why it refuses', async () => {
    const e = env();
    mockFetch(() => new Response('', { status: 500 }));
    expect(await (await lease(e, OWNER)).json()).toEqual({ error: 'Practice keeper refused' });
    for (const owner of [42, `0${OWNER}`, `${OWNER}0`, 'short']) expect(await (await lease(e, owner)).json()).toEqual({ error: 'Bad owner' });
    expect(await (await lease(makeEnv({ PRACTICE_URL: 'https://k.test' }), OWNER)).json()).toEqual({ error: 'Practice is not available' });
    expect(await (await lease(makeEnv({ PRACTICE_SECRET: 's' }), OWNER)).json()).toEqual({ error: 'Practice is not available' });
    const other = '3f1c2b6a-8d4e-4c1a-9b2f-0a1b2c3d4e60';
    expect(await (await call(e, '/v1/practice/dump', { method: 'POST', body: '{}', install: other })).json()).toEqual({ error: 'No practice coin leased' });
  });

  it('stops at the daily limit with a message', async () => {
    const e = env();
    mockFetch(() => ok({ mint: 'M' }));
    const day = Math.floor(Date.now() / 86_400_000);
    await e.STATE.put(`day:lease:${INSTALL}:${day}`, '10');
    expect(await (await lease(e, OWNER)).json()).toEqual({ error: 'Practice limit for today reached' });
  });

  it('dumps the start stage when the body is not JSON', async () => {
    const e = env();
    await e.STATE.put(`lease:${INSTALL}`, 'M');
    const calls = mockFetch(() => ok({ signatures: [] }));
    await call(e, '/v1/practice/dump', { method: 'POST', body: 'not json' });
    expect(calls[0].url).toBe('https://keeper.test/practice/dump');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ mint: 'M', stage: 'start' });
    expect(e.STATE.map.has(`lease:${INSTALL}`)).toBe(true);
  });
});

describe('hooks, messages', () => {
  it('names each refusal', async () => {
    expect(await (await call(makeEnv(), '/v1/hooks/keeper', { method: 'POST', install: null, body: '{}' })).json()).toEqual({ error: 'Keeper hook not configured' });
    const keeper = makeEnv({ KEEPER_HOOK_SECRET: 's' });
    expect(await (await call(keeper, '/v1/hooks/keeper', { method: 'POST', install: null, body: '{}' })).json()).toEqual({ error: 'Bad signature' });
    const unknown = JSON.stringify({ type: 'x', owner: WALLET, mint: 'M', at: 'now' });
    const res = await call(keeper, '/v1/hooks/keeper', { method: 'POST', install: null, body: unknown, headers: { 'x-tellslip-signature': hex(await hmac('s', unknown)) } });
    expect(await res.json()).toEqual({ error: 'Unknown event' });
    expect(await (await call(makeEnv(), '/v1/hooks/helius', { method: 'POST', install: null, body: '[]' })).json()).toEqual({ error: 'Helius hook not configured' });
    const helius = makeEnv({ HELIUS_WEBHOOK_SECRET: 'h' });
    expect(await (await call(helius, '/v1/hooks/helius', { method: 'POST', install: null, body: '[]' })).json()).toEqual({ error: 'Bad secret' });
  });

  it('writes each notification for the owner', async () => {
    const env = makeEnv({ KEEPER_HOOK_SECRET: 's', FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'p' }) });
    await env.STATE.put('fcm:token', 'cached');
    await register(env, WALLET, INSTALL, 'tok');
    const calls = mockFetch(() => ok({}));
    const send = async (e: object) => {
      const body = JSON.stringify({ owner: WALLET, mint: 'M1ntAddress', symbol: 'DOG', at: 'now', ...e });
      await call(env, '/v1/hooks/keeper', { method: 'POST', install: null, body, headers: { 'x-tellslip-signature': hex(await hmac('s', body)) } });
      return JSON.parse(String(calls.at(-1)?.init?.body)).message;
    };
    expect((await send({ type: 'tripped' })).notification).toEqual({ title: 'Selling DOG in a few seconds', body: 'The wallets you watch started selling.' });
    expect((await send({ type: 'failed' })).notification).toEqual({
      title: 'DOG: the sale did not go through',
      body: 'The price fell below your floor. Your tokens are where they were.',
    });
    const sold = await send({ type: 'sold', amount: '100', proceeds: '0.5', quote: 'SOL', extra: 7 });
    expect(sold.notification).toEqual({ title: 'You are out of DOG', body: 'Sold 100 for 0.5 SOL. Your rule, carried out by a Solana program.' });
    expect(sold.data).toEqual({ type: 'sold', owner: WALLET, mint: 'M1ntAddress', symbol: 'DOG', at: 'now', amount: '100', proceeds: '0.5', quote: 'SOL' });
    expect((await send({ type: 'sold' })).notification.body).toBe('Sold  for  . Your rule, carried out by a Solana program.');
  });

  it('asks about each new token once an hour and skips the quote mints', async () => {
    const env = makeEnv({ HELIUS_WEBHOOK_SECRET: 'h', FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'p' }) });
    await env.STATE.put('fcm:token', 'cached');
    await register(env, WALLET, INSTALL, 'tok');
    const calls = mockFetch(() => ok({}));
    const quotes = ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqgM9KCK4C3Y8f3LGKdbuKnYjGcwFRX', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'];
    const txs = [
      { signature: 'sig1', tokenTransfers: [...quotes.map((mint) => ({ toUserAccount: WALLET, mint })), { toUserAccount: WALLET, mint: 'NEW' }] },
      { tokenTransfers: [{ toUserAccount: WALLET, mint: 'OTHER' }] },
    ];
    const res = await call(env, '/v1/hooks/helius', { method: 'POST', install: null, body: JSON.stringify(txs), headers: { authorization: 'h' } });
    expect(await res.json()).toEqual({ sent: 2 });
    const msgs = calls.map((c) => JSON.parse(String(c.init?.body)).message);
    expect(msgs[0].notification).toEqual({ title: 'Guard this token?', body: 'A new token arrived in your wallet. Open Tellslip to see who would be watched.' });
    expect(msgs[0].data).toEqual({ type: 'new_token', mint: 'NEW', signature: 'sig1' });
    expect(msgs[1].data).toEqual({ type: 'new_token', mint: 'OTHER', signature: '' });
    expect(env.STATE.map.get(`seen:${WALLET}:NEW`)).toEqual({ value: '1', ttl: 3600 });
  });
});

describe('devices, removal', () => {
  it('re-registering the same wallet keeps the install linked', async () => {
    const env = makeEnv();
    await register(env, WALLET, INSTALL, 'a');
    await register(env, WALLET, INSTALL, 'b');
    expect(await devices(env, WALLET)).toHaveLength(1);
    expect(env.STATE.map.get(`install:${INSTALL}`)?.value).toBe(WALLET);
  });

  it('removing one install keeps the others', async () => {
    const env = makeEnv();
    await register(env, WALLET, 'one', 'a');
    await register(env, WALLET, 'two', 'b');
    await unregister(env, 'one');
    expect((await devices(env, WALLET)).map((d) => d.install)).toEqual(['two']);
  });
});

describe('push, the token request', () => {
  it('signs an RS256 JWT for the messaging scope, valid one hour', async () => {
    const keys = (await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const pkcs8 = new Uint8Array((await crypto.subtle.exportKey('pkcs8', keys.privateKey)) as ArrayBuffer);
    const body64 = b64.encode(pkcs8).replace(/(.{64})/g, '$1\n');
    const sa = { client_email: 'push@x.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${body64}\n-----END PRIVATE KEY-----\n`, project_id: 'p' };
    const env = makeEnv({ FCM_SERVICE_ACCOUNT: JSON.stringify(sa) });
    vi.useFakeTimers({ now: 1_765_000_000_500, toFake: ['Date'] });
    const calls = mockFetch((url) => (url.includes('oauth2') ? ok({ access_token: 'at' }) : ok({})));
    await push(env, ['t'], { title: 'T', body: 'B', data: {} });

    expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
    expect(calls[0].init?.method).toBe('POST');
    expect(new Headers(calls[0].init?.headers).get('content-type')).toBe('application/x-www-form-urlencoded');
    const jwt = new URLSearchParams(String(calls[0].init?.body)).get('assertion')!;
    const [h, p, s] = jwt.split('.');
    const dec = (x: string) => JSON.parse(new TextDecoder().decode(b64.decode(x)));
    expect(dec(h)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(dec(p)).toEqual({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_765_000_000,
      exp: 1_765_003_600,
    });
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', keys.publicKey, b64.decode(s) as Uint8Array<ArrayBuffer>, new TextEncoder().encode(`${h}.${p}`));
    expect(valid).toBe(true);

    expect(calls[1].init?.method).toBe('POST');
    const sendHeaders = new Headers(calls[1].init?.headers);
    expect(sendHeaders.get('authorization')).toBe('Bearer at');
    expect(sendHeaders.get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[1].init?.body)).message).toEqual({
      token: 't',
      notification: { title: 'T', body: 'B' },
      data: {},
      android: { priority: 'high', notification: { channel_id: 'guards', visibility: 'PUBLIC' } },
    });
  });
});
