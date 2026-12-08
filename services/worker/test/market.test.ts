import { afterEach, describe, expect, it, vi } from 'vitest';

import { FAUCETS_PER_DAY } from '../src/market';
import { call, makeEnv, mockFetch } from './helpers';

const OWNER = 'G7bLabYPXjHafNcPpGAPq91WEokVUsXuQkXziiwZTgw2';
const MINT = '5jtbhoRGkN21Qjys3WT5GRJXLz6RExkbZ7UDAZJ7iCJw';
const env = () => makeEnv({ PRACTICE_URL: 'https://keeper.test', PRACTICE_SECRET: 's3cret' });
const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('sheet', () => {
  it('forwards the mint and owner to the keeper, refusals included', async () => {
    const calls = mockFetch(() => new Response(JSON.stringify({ refused: 'Someone can freeze this token' })));
    const res = await call(env(), '/v1/sheet', post({ mint: MINT, owner: OWNER }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ refused: 'Someone can freeze this token', cluster: 'devnet' });
    expect(calls[0].url).toBe('https://keeper.test/sheet');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ mint: MINT, owner: OWNER });
    expect(new Headers(calls[0].init?.headers).get('x-practice-secret')).toBe('s3cret');
  });

  it('refuses a bad mint or owner before asking', async () => {
    const calls = mockFetch(() => new Response('{}'));
    expect((await call(env(), '/v1/sheet', post({ mint: 'x', owner: OWNER }))).status).toBe(400);
    const res = await call(env(), '/v1/sheet', post({ mint: MINT, owner: 7 }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Bad owner' });
    expect(calls).toHaveLength(0);
  });
});

describe('market', () => {
  it('lists the coins', async () => {
    const calls = mockFetch(() => new Response(JSON.stringify({ coins: [{ symbol: 'FERN' }] })));
    const res = await call(env(), '/v1/market/coins');
    expect(await res.json()).toEqual({ coins: [{ symbol: 'FERN' }], cluster: 'devnet' });
    expect(calls[0].url).toBe('https://keeper.test/market/coins');
  });

  it('gives from the faucet a few times a day, and a failed gift does not count', async () => {
    const e = env();
    const calls = mockFetch(() => new Response(JSON.stringify({ signature: 's' })));
    expect((await call(e, '/v1/market/faucet', post({ owner: 'nope' }))).status).toBe(400);
    for (let i = 0; i < FAUCETS_PER_DAY; i++) {
      vi.setSystemTime(Date.now() + 61_000);
      expect((await call(e, '/v1/market/faucet', post({ owner: OWNER }))).status).toBe(200);
    }
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ owner: OWNER });
    vi.setSystemTime(Date.now() + 61_000);
    expect((await call(e, '/v1/market/faucet', post({ owner: OWNER }))).status).toBe(429);

    const f = env();
    mockFetch(() => new Response('{"error":"no"}', { status: 400 }));
    expect((await call(f, '/v1/market/faucet', post({ owner: OWNER }))).status).toBe(502);
    const counts = [...f.STATE.map].filter(([k]) => k.startsWith('day:faucet:')).map(([, v]) => v);
    expect(counts).toEqual([{ value: '0', ttl: 2 * 86_400 }]);
  });

  it('is unavailable without a keeper', async () => {
    expect((await call(makeEnv(), '/v1/market/coins')).status).toBe(503);
  });
});
