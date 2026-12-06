import { afterEach, describe, expect, it, vi } from 'vitest';

import { LEASES_PER_DAY } from '../src/practice';
import { call, makeEnv, mockFetch } from './helpers';

const OWNER = 'G7bLabYPXjHafNcPpGAPq91WEokVUsXuQkXziiwZTgw2';
const MINT = '5jtbhoRGkN21Qjys3WT5GRJXLz6RExkbZ7UDAZJ7iCJw';
const env = () => makeEnv({ PRACTICE_URL: 'https://keeper.test', PRACTICE_SECRET: 's3cret' });
const post = (path: string, body: object, install?: string) =>
  ({ path, init: { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, install } });

afterEach(() => vi.unstubAllGlobals());

describe('practice', () => {
  it('leases through the keeper with the secret, then dumps only that coin', async () => {
    const e = env();
    const calls = mockFetch((url) => new Response(JSON.stringify(url.endsWith('lease') ? { mint: MINT } : { signatures: ['x'] })));
    const l = post('/v1/practice/lease', { owner: OWNER });
    const res = await call(e, l.path, l.init);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mint: MINT, cluster: 'devnet' });
    expect(new Headers(calls[0].init?.headers).get('x-practice-secret')).toBe('s3cret');

    const d = await call(e, '/v1/practice/dump', { method: 'POST', body: '{}' });
    expect(d.status).toBe(200);
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ mint: MINT, stage: 'start' });
    const r = await call(e, '/v1/practice/dump', { method: 'POST', body: JSON.stringify({ stage: 'rest' }) });
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ mint: MINT, stage: 'rest' });
    expect(r.status).toBe(200);
    expect((await call(e, '/v1/practice/dump', { method: 'POST', body: '{}' })).status).toBe(409);
  });

  it('refuses a bad owner and caps leases per day', async () => {
    const e = env();
    mockFetch(() => new Response(JSON.stringify({ mint: MINT })));
    const bad = post('/v1/practice/lease', { owner: 'not-an-address' });
    expect((await call(e, bad.path, bad.init)).status).toBe(400);
    const ok = post('/v1/practice/lease', { owner: OWNER });
    for (let i = 0; i < LEASES_PER_DAY; i++) {
      // Spread over minutes so the per-minute limit stays out of the way.
      vi.setSystemTime(Date.now() + 61_000);
      expect((await call(e, ok.path, ok.init)).status).toBe(200);
    }
    vi.setSystemTime(Date.now() + 61_000);
    expect((await call(e, ok.path, ok.init)).status).toBe(429);
    vi.useRealTimers();
  });

  it('is unavailable without a keeper', async () => {
    const l = post('/v1/practice/lease', { owner: OWNER });
    expect((await call(makeEnv(), l.path, l.init)).status).toBe(503);
  });
});
