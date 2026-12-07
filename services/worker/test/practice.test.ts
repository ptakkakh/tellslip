import { afterEach, describe, expect, it, vi } from 'vitest';

import { LEASES_PER_DAY, WAKE_WAITS_MS } from '../src/practice';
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

  it('tries again while the keeper wakes, and never past a refusal', async () => {
    vi.useFakeTimers();
    const e = env();
    const l = post('/v1/practice/lease', { owner: OWNER });
    // Down, then the host's 503 while the machine starts, then the lease.
    let n = 0;
    const calls = mockFetch(() => {
      n++;
      if (n === 1) throw new TypeError('fetch failed');
      return n === 2 ? new Response('starting', { status: 503 }) : new Response(JSON.stringify({ mint: MINT }));
    });
    const p = call(e, l.path, l.init);
    // Each try waits its turn.
    await vi.advanceTimersByTimeAsync(WAKE_WAITS_MS[0] - 1);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(WAKE_WAITS_MS[1]);
    const res = await p;
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(3);

    // A 400 is the keeper's own answer: no second try.
    vi.setSystemTime(Date.now() + 61_000);
    const refused = mockFetch(() => new Response('{"error":"no"}', { status: 400 }));
    const r = await call(e, l.path, l.init);
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: 'Practice keeper refused' });
    expect(refused).toHaveLength(1);
    vi.useRealTimers();
  });

  it('gives up after the last wait, and the failed lease does not count', async () => {
    vi.useFakeTimers();
    const e = env();
    const l = post('/v1/practice/lease', { owner: OWNER });
    const calls = mockFetch(() => {
      throw new TypeError('fetch failed');
    });
    const p = call(e, l.path, l.init);
    await vi.advanceTimersByTimeAsync(WAKE_WAITS_MS.reduce((a, b) => a + b, 0));
    const res = await p;
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: 'Practice keeper did not answer' });
    expect(calls).toHaveLength(WAKE_WAITS_MS.length + 1);
    const counts = [...e.STATE.map].filter(([k]) => k.startsWith('day:lease:')).map(([, v]) => v);
    expect(counts).toEqual([{ value: '0', ttl: 2 * 86_400 }]);
    vi.useRealTimers();
  });

  it('is unavailable without a keeper', async () => {
    const l = post('/v1/practice/lease', { owner: OWNER });
    expect((await call(makeEnv(), l.path, l.init)).status).toBe(503);
  });
});
