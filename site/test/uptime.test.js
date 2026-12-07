// The status page's reading of the hourly uptime log.
import { describe, expect, it } from 'vitest';

import { CHECKS, STALE_MS, TICK_MS, detail, isUp, parseLines, rows } from '../status/uptime.js';

const NOW = Date.parse('2026-12-07T12:30:00Z');
const at = (msAgo) => new Date(NOW - msAgo).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

const worker = (msAgo, ok = true, http = 200) => ({ at: at(msAgo), check: 'worker', http, body: { ok, time: at(msAgo) } });
const keeper = (msAgo, tickAgo = 3_000, http = 200) => ({
  at: at(msAgo),
  check: 'keeper',
  http,
  body: { cluster: 'devnet', last: { at: at(msAgo + tickAgo) }, lastError: null, canary: null },
});
const canary = (msAgo, c) => ({ at: at(msAgo), check: 'canary', http: 200, body: { canary: c } });

describe('CHECKS', () => {
  it('names each service and what it does', () => {
    expect(CHECKS).toEqual([
      { check: 'worker', name: 'Worker', what: 'CoinGecko proxy and sign-in' },
      { check: 'keeper', name: 'Keeper', what: 'watches guards and sends the sales' },
      { check: 'canary', name: 'Devnet canary', what: 'arms a practice guard and sells it' },
    ]);
  });
});

describe('parseLines', () => {
  it('keeps lines with a check and a time, and skips the rest', () => {
    const text = [
      JSON.stringify(worker(0)),
      '',
      '   ',
      '{broken',
      'null',
      JSON.stringify({ at: 'not a time', check: 'worker' }),
      JSON.stringify({ at: at(0), check: 7 }),
      JSON.stringify(keeper(0)),
    ].join('\n');
    expect(parseLines(text).map((e) => e.check)).toEqual(['worker', 'keeper']);
  });
});

describe('isUp', () => {
  it('needs HTTP 200 and the Worker saying ok', () => {
    expect(isUp(worker(0))).toBe(true);
    expect(isUp(worker(0, false))).toBe(false);
    expect(isUp(worker(0, true, 503))).toBe(false);
    expect(isUp({ at: at(0), check: 'worker', http: 200, body: 'ok' })).toBe(false);
    expect(isUp({ at: at(0), check: 'worker', http: 200, body: null })).toBe(false);
  });

  it('needs the keeper to have ticked shortly before the probe', () => {
    expect(isUp(keeper(0, TICK_MS))).toBe(true);
    expect(isUp(keeper(0, TICK_MS + 1))).toBe(false);
    expect(isUp({ ...keeper(0), body: { last: null } })).toBe(false);
    expect(isUp({ ...keeper(0), body: null })).toBe(false);
    expect(isUp(keeper(0, 0, 500))).toBe(false);
  });

  it('needs the canary to have sold, and knows no other check', () => {
    expect(isUp(canary(0, { ok: true, seconds: 21 }))).toBe(true);
    expect(isUp(canary(0, { ok: false }))).toBe(false);
    expect(isUp(canary(0, null))).toBe(false);
    expect(isUp({ at: at(0), check: 'canary', http: 200, body: null })).toBe(false);
    expect(isUp({ at: at(0), check: 'other', http: 200, body: { ok: true, canary: { ok: true } } })).toBe(false);
  });
});

describe('detail', () => {
  it('names the failure, or the canary time', () => {
    expect(detail(worker(0, true, 0))).toBe('No answer');
    expect(detail(worker(0, true, 502))).toBe('HTTP 502');
    expect(detail(worker(0))).toBe('');
    expect(detail(keeper(0))).toBe('');
    expect(detail(keeper(0, TICK_MS + 1))).toBe('Last tick too old');
    expect(detail(canary(0, { ok: true, seconds: 21 }))).toBe('Sold in 21 s');
    expect(detail(canary(0, { ok: false, error: 'x'.repeat(200) }))).toBe(`Failed: ${'x'.repeat(120)}`);
    expect(detail(canary(0, { ok: false }))).toBe('Failed: no reason given');
    expect(detail(canary(0, null))).toBe('');
    expect(detail({ at: at(0), check: 'canary', http: 200, body: null })).toBe('');
    expect(detail({ ...keeper(0), body: { ...keeper(0).body, canary: { ok: true, seconds: 5 } } })).toBe('');
  });
});

describe('rows', () => {
  it('is empty before the first check', () => {
    expect(rows([], NOW)).toEqual([]);
  });

  it('lists each check that reported, in page order, from its latest line', () => {
    const entries = [canary(30 * MIN, { ok: true, seconds: 19 }), worker(90 * MIN, false), worker(30 * MIN), keeper(30 * MIN)];
    const r = rows(entries, NOW);
    expect(r.map((x) => x.check)).toEqual(CHECKS.map((c) => c.check));
    expect(r[0]).toEqual({
      check: 'worker',
      name: 'Worker',
      what: 'CoinGecko proxy and sign-in',
      state: 'up',
      label: 'Up',
      detail: '',
      checked: '30 min ago',
      day: '1 of 2 checks up in the last 24 h',
    });
    expect(r[2]).toMatchObject({ state: 'up', detail: 'Sold in 19 s' });
  });

  it('takes the newest line even when the log is out of order, and the later of equal times', () => {
    const a = worker(10 * MIN, false);
    const b = { ...worker(10 * MIN), body: { ok: true } };
    expect(rows([worker(5 * MIN, false), worker(60 * MIN)], NOW)[0].state).toBe('down');
    expect(rows([a, b], NOW)[0].state).toBe('up');
    expect(rows([b, a], NOW)[0].state).toBe('down');
  });

  it('says down, and no recent check once the last one is old', () => {
    expect(rows([worker(STALE_MS, true, 503)], NOW)[0]).toMatchObject({ state: 'down', label: 'Down', detail: 'HTTP 503', checked: '2 h ago' });
    expect(rows([worker(STALE_MS + 1)], NOW)[0]).toMatchObject({ state: 'stale', label: 'No recent check', checked: '2 h ago' });
  });

  it('counts only the last 24 hours', () => {
    const r = rows([worker(24 * HOUR + 1, false), worker(24 * HOUR), worker(89 * MIN)], NOW)[0];
    expect(r.day).toBe('2 of 2 checks up in the last 24 h');
    expect(r.checked).toBe('89 min ago');
    expect(rows([worker(90 * MIN)], NOW)[0].checked).toBe('2 h ago');
  });
});
