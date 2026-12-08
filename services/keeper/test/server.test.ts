import { createHmac } from 'node:crypto';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { address } from '@solana/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readConfig } from '../src/config';
import { report } from '../src/hook';
import { FAILURE_PAUSE_MS, runTicks } from '../src/loop';
import { MAX_BODY, type PracticeDesk, handler, newStatus, readBody, sameSecret, serializer } from '../src/server';

const KEY = JSON.stringify(Array.from({ length: 64 }, (_, i) => i));
const KEEPER = address('4xjEWqTRZNsrfQSScgGe2fj3tkNSEQxqZ9SBJRsrvVVP');
const OWNER = 'G7bLabYPXjHafNcPpGAPq91WEokVUsXuQkXziiwZTgw2';
const tickResult = (sent = 0, errors = 0) => ({ slot: 5n, guards: 1, decisions: { none: 1 }, sent, errors });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readConfig', () => {
  const base = { CLUSTER: 'devnet', RPC_URL: 'http://rpc', KEEPER_KEYPAIR: KEY };
  const files = (map: Record<string, string>) => (p: string) => {
    if (!(p in map)) throw new Error(`no file ${p}`);
    return map[p];
  };

  it('reads the defaults', () => {
    const c = readConfig(base, files({}));
    expect(c).toMatchObject({
      cluster: 'devnet',
      rpcUrl: 'http://rpc',
      intervalMs: 2000,
      port: 8080,
      pumpswapFeeBps: 100n,
      microLamports: 50_000n,
      hook: { url: undefined, secret: undefined },
    });
    expect(c.keeperSecret).toEqual(Uint8Array.from(JSON.parse(KEY) as number[]));
    expect(c.programId).toBeUndefined();
    expect(c.tip).toBeUndefined();
    expect(c.practice).toBeUndefined();
  });

  it('reads every setting', () => {
    const c = readConfig(
      {
        ...base,
        KEEPER_KEYPAIR: undefined,
        KEEPER_KEYPAIR_PATH: '/k.json',
        PROGRAM_ID: KEEPER,
        TICK_MS: '1500',
        PORT: '9000',
        WORKER_HOOK_URL: 'https://w/hook',
        KEEPER_HOOK_SECRET: 'h',
        PUMPSWAP_FEE_BPS: '30',
        PRIORITY_MICROLAMPORTS: '7',
        JITO_TIP_ACCOUNT: OWNER,
        JITO_TIP_LAMPORTS: '1000',
        PRACTICE_COINS_DIR: '/coins',
        PRACTICE_SECRET: 'p',
        PRACTICE_PAYER_PATH: '/payer.json',
        CANARY_EVERY_MS: '300000',
      },
      files({ '/k.json': KEY, '/payer.json': KEY }),
    );
    expect(c).toMatchObject({
      programId: KEEPER,
      intervalMs: 1500,
      port: 9000,
      hook: { url: 'https://w/hook', secret: 'h' },
      pumpswapFeeBps: 30n,
      microLamports: 7n,
      tip: { to: OWNER, lamports: 1000n },
      practice: { coins: { dir: '/coins' }, secret: 'p', canaryEveryMs: 300_000 },
    });
    expect(c.practice?.payerSecret).toHaveLength(64);
  });

  it('reads an inline practice payer and a tip of zero by default', () => {
    const c = readConfig({ ...base, PRACTICE_COINS_DIR: '/c', PRACTICE_SECRET: 'p', PRACTICE_PAYER: KEY, JITO_TIP_ACCOUNT: OWNER }, files({}));
    expect(c.practice?.canaryEveryMs).toBe(0);
    expect(c.tip?.lamports).toBe(0n);
  });

  it('takes the practice coins inline, ahead of a folder', () => {
    const inline = { ...base, PRACTICE_COINS: '[]', PRACTICE_SECRET: 'p', PRACTICE_PAYER: KEY };
    expect(readConfig(inline, files({})).practice?.coins).toEqual({ json: '[]' });
    expect(readConfig({ ...inline, PRACTICE_COINS_DIR: '/c' }, files({})).practice?.coins).toEqual({ json: '[]' });
    expect(readConfig({ ...base, PRACTICE_COINS: '[]' }, files({})).practice).toBeUndefined();
  });

  it('reads the market only with practice, inline or from a file, with its delays', () => {
    const practice = { ...base, PRACTICE_COINS: '[]', PRACTICE_SECRET: 'p', PRACTICE_PAYER: KEY };
    expect(readConfig({ ...base, MARKET_COINS: '[]' }, files({})).market).toBeUndefined();
    expect(readConfig(practice, files({})).market).toBeUndefined();
    expect(readConfig({ ...practice, MARKET_COINS: '[1]' }, files({})).market).toEqual({ coins: '[1]', minDelayS: 120, maxDelayS: 900 });
    expect(readConfig({ ...practice, MARKET_COINS_PATH: '/m.json', MARKET_DELAY_MIN_S: '5', MARKET_DELAY_MAX_S: '5' }, files({ '/m.json': '[2]' })).market).toEqual({
      coins: '[2]',
      minDelayS: 5,
      maxDelayS: 5,
    });
    expect(() => readConfig({ ...practice, MARKET_COINS: '[]', MARKET_DELAY_MIN_S: '9', MARKET_DELAY_MAX_S: '8' }, files({}))).toThrow(/below/);
  });

  it('needs both the coins and the secret for practice', () => {
    expect(readConfig({ ...base, PRACTICE_COINS_DIR: '/c' }, files({})).practice).toBeUndefined();
    expect(readConfig({ ...base, PRACTICE_SECRET: 'p' }, files({})).practice).toBeUndefined();
  });

  it('refuses what it cannot run', () => {
    expect(() => readConfig({ ...base, CLUSTER: undefined }, files({}))).toThrow('CLUSTER is not set');
    expect(() => readConfig({ ...base, CLUSTER: 'testnet' }, files({}))).toThrow('Unknown CLUSTER testnet');
    expect(() => readConfig({ ...base, RPC_URL: '' }, files({}))).toThrow('RPC_URL is not set');
    expect(() => readConfig({ ...base, KEEPER_KEYPAIR: undefined }, files({}))).toThrow('KEEPER_KEYPAIR_PATH is not set');
    expect(() => readConfig({ ...base, KEEPER_KEYPAIR: '[1,2]' }, files({}))).toThrow('KEEPER_KEYPAIR is not a 64-byte keypair');
    expect(() => readConfig({ ...base, KEEPER_KEYPAIR: '{}' }, files({}))).toThrow('KEEPER_KEYPAIR is not a 64-byte keypair');
    expect(() => readConfig({ ...base, TICK_MS: 'fast' }, files({}))).toThrow('TICK_MS is not a number');
    expect(() => readConfig({ ...base, PORT: '-1' }, files({}))).toThrow('PORT is not a number');
    expect(() => readConfig({ ...base, CLUSTER: 'mainnet', PRACTICE_COINS_DIR: '/c', PRACTICE_SECRET: 'p', PRACTICE_PAYER: KEY }, files({}))).toThrow(
      'Practice never runs on mainnet',
    );
  });

  it('treats an empty number as its default', () => {
    expect(readConfig({ ...base, TICK_MS: '' }, files({})).intervalMs).toBe(2000);
    expect(readConfig({ ...base, TICK_MS: '0' }, files({})).intervalMs).toBe(0);
  });
});

describe('helpers', () => {
  it('sameSecret: only an equal string of the same length', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abd', 'abc')).toBe(false);
    expect(sameSecret('ab', 'abc')).toBe(false);
    expect(sameSecret(['abc'], 'abc')).toBe(false);
    expect(sameSecret(undefined, 'abc')).toBe(false);
    expect(sameSecret('', '')).toBe(false);
  });

  it('serializer: one job at a time, failures do not block the queue', async () => {
    const serial = serializer();
    const order: string[] = [];
    let release!: () => void;
    const first = serial(() => new Promise<void>((r) => (release = r)).then(() => order.push('first')));
    const failing = serial(async () => {
      order.push('second');
      throw new Error('boom');
    });
    const third = serial(async () => order.push('third'));
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await first;
    await expect(failing).rejects.toThrow('boom');
    await third;
    expect(order).toEqual(['first', 'second', 'third']);
  });
});

describe('report', () => {
  const event = { type: 'sold' as const, owner: OWNER, mint: 'M', at: 'now' };

  it('does nothing without a URL or a secret', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await report(undefined, 's', event);
    await report('https://w', undefined, event);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('signs the exact body with HMAC-SHA256', async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await report('https://w/hook', 's3cret', event);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://w/hook');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['content-type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify(event));
    expect(headers['x-tellslip-signature']).toBe(createHmac('sha256', 's3cret').update(JSON.stringify(event)).digest('hex'));
  });

  it('fails when the Worker refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 401 }));
    await expect(report('https://w', 's', event)).rejects.toThrow('Worker hook 401');
  });
});

describe('runTicks', () => {
  it('records each tick, logs only ticks that did something and waits out the interval', async () => {
    const status = newStatus();
    const results = [tickResult(), tickResult(1)];
    const logs: Record<string, unknown>[] = [];
    const sleeps: number[] = [];
    let t = 1_000_000;
    let n = 0;
    await runTicks({
      tick: async () => {
        t += 300;
        return results[n++];
      },
      status,
      intervalMs: 2000,
      log: (l) => logs.push(l),
      stopped: () => n >= 2,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      now: () => t,
    });
    expect(sleeps).toEqual([1700, 1700]);
    expect(logs).toEqual([{ event: 'tick', ...tickResult(1) }]);
    expect(status.last).toEqual({ ...tickResult(1), at: new Date(t).toISOString() });
    expect(status.lastError).toBeNull();
  });

  it('logs errors as ticks too', async () => {
    const logs: Record<string, unknown>[] = [];
    let n = 0;
    await runTicks({ tick: async () => (n++, tickResult(0, 2)), status: newStatus(), intervalMs: 0, log: (l) => logs.push(l), stopped: () => n >= 1, sleep: async () => {} });
    expect(logs).toEqual([{ event: 'tick', ...tickResult(0, 2) }]);
  });

  it('keeps the error and pauses at least 10 seconds after a failure, then clears it', async () => {
    const status = newStatus();
    const sleeps: number[] = [];
    const logs: Record<string, unknown>[] = [];
    let n = 0;
    await runTicks({
      tick: async () => {
        n++;
        if (n === 1) throw new Error('x'.repeat(600));
        return tickResult();
      },
      status,
      intervalMs: 2000,
      log: (l) => logs.push(l),
      stopped: () => n >= 2 && status.lastError === null,
      sleep: async (ms) => {
        sleeps.push(ms);
        if (n === 1) {
          expect(status.lastError).toHaveLength(500);
          expect(status.lastError?.startsWith('Error: xxx')).toBe(true);
        }
      },
      now: () => 0,
    });
    expect(sleeps).toEqual([FAILURE_PAUSE_MS, 2000]);
    expect(logs[0]).toEqual({ event: 'tick_failed', error: expect.stringMatching(/^Error: x+$/) });
    expect(status.lastError).toBeNull();
  });

  it('uses the longer interval after a failure when it is above 10 seconds', async () => {
    const sleeps: number[] = [];
    let n = 0;
    await runTicks({
      tick: async () => {
        n++;
        throw new Error('down');
      },
      status: newStatus(),
      intervalMs: 15_000,
      log: () => {},
      stopped: () => n >= 1,
      sleep: async (ms) => void sleeps.push(ms),
      now: () => 0,
    });
    expect(sleeps).toEqual([15_000]);
  });

  it('never sleeps a negative time and stops before the first tick when asked', async () => {
    const sleeps: number[] = [];
    let t = 0;
    let n = 0;
    await runTicks({
      tick: async () => {
        n++;
        t += 5000;
        return tickResult();
      },
      status: newStatus(),
      intervalMs: 2000,
      log: () => {},
      stopped: () => n >= 1,
      sleep: async (ms) => void sleeps.push(ms),
      now: () => t,
    });
    expect(sleeps).toEqual([0]);
    const tick = vi.fn();
    await runTicks({ tick, status: newStatus(), intervalMs: 1, log: () => {}, stopped: () => true });
    expect(tick).not.toHaveBeenCalled();
  });

  it('sleeps for real by default', async () => {
    let n = 0;
    const started = Date.now();
    await runTicks({ tick: async () => (n++, tickResult()), status: newStatus(), intervalMs: 30, log: () => {}, stopped: () => n >= 1 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
  });
});

describe('handler', () => {
  let server: Server;
  afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

  async function start(opts: Partial<Parameters<typeof handler>[0]> = {}) {
    const logs: Record<string, unknown>[] = [];
    const status = newStatus();
    server = createServer(handler({ cluster: 'devnet', keeper: KEEPER, status, intervalMs: 2000, log: (l) => logs.push(l), ...opts }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { url, logs, status: opts.status ?? status };
  }

  it('reports stale health until a tick, fresh within 30 s or 10 intervals', async () => {
    let t = Date.parse('2026-12-06T12:00:00Z');
    const { url, status } = await start({ now: () => t, intervalMs: 5000 });
    let res = await fetch(`${url}/health`);
    expect([res.status, await res.text()]).toEqual([503, 'stale']);
    status.last = { ...tickResult(), at: new Date(t).toISOString() };
    t += 49_999;
    res = await fetch(`${url}/health`);
    expect([res.status, await res.text()]).toEqual([200, 'ok']);
    t += 1;
    expect((await fetch(`${url}/health`)).status).toBe(503);
  });

  it('keeps health fresh for at least 30 s with short intervals', async () => {
    let t = 0;
    const status = newStatus();
    status.last = { ...tickResult(), at: new Date(0).toISOString() };
    const { url } = await start({ now: () => t, intervalMs: 100, status });
    t = 29_999;
    expect((await fetch(`${url}/health`)).status).toBe(200);
    t = 30_000;
    expect((await fetch(`${url}/health`)).status).toBe(503);
  });

  it('shows the status with bigints as strings', async () => {
    const status = newStatus();
    status.last = { ...tickResult(), at: 'now' };
    status.lastError = 'e';
    const { url } = await start({ status });
    const res = await fetch(`${url}/status`);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({ cluster: 'devnet', keeper: KEEPER, last: { slot: '5', guards: 1, decisions: { none: 1 }, sent: 0, errors: 0, at: 'now' }, lastError: 'e', canary: null });
  });

  it('answers 404 elsewhere, and for practice paths when practice is off', async () => {
    const { url } = await start();
    expect((await fetch(`${url}/nope`)).status).toBe(404);
    expect((await fetch(`${url}/practice/lease`, { method: 'POST', body: '{}' })).status).toBe(404);
  });

  describe('practice', () => {
    const desk = (over: Partial<PracticeDesk> = {}): PracticeDesk => ({
      lease: vi.fn(async (owner) => ({ owner, amount: 5n })),
      dump: vi.fn(async () => ['sig']),
      ...over,
    });
    const post = (url: string, path: string, body: string, secret = 's3cret') =>
      fetch(`${url}${path}`, { method: 'POST', body, headers: { 'x-practice-secret': secret } });

    it('needs the secret', async () => {
      const d = desk();
      const { url } = await start({ practice: { desk: d, secret: 's3cret', serial: serializer() } });
      expect((await post(url, '/practice/lease', '{}', 'wrong!')).status).toBe(401);
      expect(d.lease).not.toHaveBeenCalled();
    });

    it('leases to the owner and dumps by stage', async () => {
      const d = desk();
      const { url, logs } = await start({ practice: { desk: d, secret: 's3cret', serial: serializer() } });
      const lease = await post(url, '/practice/lease', JSON.stringify({ owner: OWNER }));
      expect(lease.status).toBe(200);
      expect(lease.headers.get('content-type')).toBe('application/json');
      expect(await lease.json()).toEqual({ owner: OWNER, amount: '5' });
      expect(d.lease).toHaveBeenCalledWith(OWNER);

      expect(await (await post(url, '/practice/dump', JSON.stringify({ mint: 'M', stage: 'rest' }))).json()).toEqual({ signatures: ['sig'] });
      await post(url, '/practice/dump', JSON.stringify({ mint: 'M', stage: 'other' }));
      await post(url, '/practice/dump', '');
      expect(vi.mocked(d.dump).mock.calls).toEqual([
        ['M', 'rest'],
        ['M', 'start'],
        [undefined, 'start'],
      ]);
      expect(logs).toContainEqual({ event: '/practice/lease', ok: true });
      expect(logs).toContainEqual({ event: '/practice/dump', ok: true });
    });

    it('returns the error as JSON and logs it', async () => {
      const d = desk({ dump: async () => Promise.reject(new Error('Not a practice coin')) });
      const { url, logs } = await start({ practice: { desk: d, secret: 's3cret', serial: serializer() } });
      const res = await post(url, '/practice/dump', JSON.stringify({ mint: 'M' }));
      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toBe('application/json');
      expect(await res.json()).toEqual({ error: 'Error: Not a practice coin' });
      expect(logs).toContainEqual({ event: '/practice/dump', error: 'Error: Not a practice coin' });
      expect((await post(url, '/practice/lease', JSON.stringify({ owner: 'bad' }))).status).toBe(400);
    });

    it('serves more routes behind the same secret, outside the queue', async () => {
      const sheet = async (b: Record<string, string>) => ({ mint: b.mint });
      const { url, logs } = await start({ practice: { desk: desk(), secret: 's3cret', serial: serializer(), routes: { '/sheet': sheet } } });
      expect((await post(url, '/sheet', '{}', 'wrong!')).status).toBe(401);
      const res = await post(url, '/sheet', JSON.stringify({ mint: 'M' }));
      expect(await res.json()).toEqual({ mint: 'M' });
      expect(logs).toContainEqual({ event: '/sheet', ok: true });
      expect((await post(url, '/other', '{}')).status).toBe(404);
      expect((await post(url, '/practice/lease', '{oops')).status).toBe(400);
    });

    it('cuts the error message to 200 characters', async () => {
      const d = desk({ dump: async () => Promise.reject(new Error('y'.repeat(400))) });
      const { url, logs } = await start({ practice: { desk: d, secret: 's3cret', serial: serializer() } });
      const res = await post(url, '/practice/dump', '{}');
      expect(((await res.json()) as { error: string }).error).toHaveLength(200);
      expect(String(logs[0].error)).toHaveLength(300);
    });

    it('refuses a body over 4 KiB', async () => {
      const d = desk();
      const { url } = await start({ practice: { desk: d, secret: 's3cret', serial: serializer() } });
      const res = await post(url, '/practice/lease', JSON.stringify({ owner: 'x'.repeat(MAX_BODY) })).catch(() => null);
      if (res) expect(res.status).toBe(400);
      expect(d.lease).not.toHaveBeenCalled();
    });

    it('only POST reaches practice', async () => {
      const { url } = await start({ practice: { desk: desk(), secret: 's3cret', serial: serializer() } });
      expect((await fetch(`${url}/practice/lease`)).status).toBe(404);
    });
  });
});

describe('readBody', () => {
  it('reads an empty body as an empty object', async () => {
    const { Readable } = await import('node:stream');
    const req = Readable.from([]) as unknown as Parameters<typeof readBody>[0];
    await expect(readBody(req)).resolves.toEqual({});
  });
});
