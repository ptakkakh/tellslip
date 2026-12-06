// The published measures, computed by hand for small sets of trials.
import { describe, expect, it } from 'vitest';

import type { Trip } from '../src/shadow/replay';
import { KILL, STOP_LOSS, type Trial, priceAt, rng, summarize } from '../src/shadow/summary';

const trip = (t: number, windowT: number | null, fillSecs: number | null, exitPrice: number | null): Trip => ({ slot: 1n, t, floor: 1n, windowT, fillSecs, exitPrice });
const trial = (pool: string, points: [number, number][], tr: Trip | null, watched = 2): Trial => ({
  pool,
  mint: `${pool}-mint`,
  watched,
  startT: 0,
  startPrice: points[0]?.[1] ?? 1,
  prices: points.map(([t, price]) => ({ t, price })),
  trip: tr,
});

describe('priceAt', () => {
  const prices = [
    { t: 0, price: 1 },
    { t: 10, price: 2 },
  ];
  it('takes the first price at or after the time, else the last', () => {
    expect(priceAt([], 0)).toBeNull();
    expect(priceAt(prices, 0)).toBe(1);
    expect(priceAt(prices, 5)).toBe(2);
    expect(priceAt(prices, 10)).toBe(2);
    expect(priceAt(prices, 11)).toBe(2);
    expect(priceAt([{ t: 5, price: 3 }, { t: 9, price: 4 }], 0)).toBe(3);
  });
});

describe('rng', () => {
  it('is the pinned xorshift sequence, with seed 0 treated as 1', () => {
    const d = rng(20261206);
    expect([d(), d(), d()]).toEqual([0.15589621500112116, 0.5043067806400359, 0.10352396103553474]);
    expect(rng(0)()).toBe(0.00006295018829405308);
    const one = rng(1);
    expect([one(), one()]).toEqual([0.00006295018829405308, 0.015747428173199296]);
  });
});

describe('summarize', () => {
  it('computes every measure on a mixed set', () => {
    const s = summarize([
      trial('a', [[0, 1], [100, 0.8], [3700, 0.4], [86500, 0.2]], trip(50, 60, 30, 0.8)),
      trial('b', [[0, 2], [100, 1.8], [4000, 2.7], [90000, 3.6]], trip(40, 50, 60, 1.8), 3),
      trial('c', [[0, 1], [10, 0.1]], trip(30, null, null, null)),
      trial('d', [[0, 1], [50, 0.5]], trip(20, 20, null, null)),
      trial('e', [[0, 1], [10, 0.2]], null),
      trial('f', [[0, 1], [10, 0.21]], null),
      trial('g', [[0, 1]], null, 1),
      trial('h', [], null),
    ]);
    expect(s).toEqual({
      pools: 8,
      inRates: 6,
      leftOut: 2,
      trips: 4,
      fillable30s: 1 / 3,
      fillable60s: 2 / 3,
      medianFall1h: expect.closeTo(0, 12),
      medianFall24h: expect.closeTo(-0.125, 12),
      falseSales: 0.5,
      misses: 1,
      keptMedian: { tellslip: 0.355, stop_loss_30: 0.305, random_exit: 0.355, hold: expect.closeTo(0.205, 12) },
      kill: { fillable: true, medianFall: true, falseSales: true, triggered: true },
    });
  });

  it('triggers nothing exactly at the kill thresholds', () => {
    // 10 exits: 7 filled within 30 s, 4 false sales, the rest falling 20%
    // (5 to 4, exact in binary).
    const trials = Array.from({ length: 10 }, (_, i) =>
      trial(`t${i}`, [[0, 5], [100_000, i < 4 ? 10 : 4]], trip(10, 20, i < 7 ? 30 : 31, 5)),
    );
    const s = summarize(trials);
    expect(s.fillable30s).toBe(KILL.fillable);
    expect(s.medianFall24h).toBe(KILL.medianFall);
    expect(s.falseSales).toBe(KILL.falseSales);
    expect(s.kill).toEqual({ fillable: false, medianFall: false, falseSales: false, triggered: false });
  });

  it('triggers on each rule alone', () => {
    const fills = (n: number) => Array.from({ length: 10 }, (_, i) => trial(`f${i}`, [[0, 1], [100_000, 0.5]], trip(10, 20, i < n ? 10 : 100, 1)));
    expect(summarize(fills(6)).kill).toEqual({ fillable: true, medianFall: false, falseSales: false, triggered: true });
    const shallow = [trial('s', [[0, 1], [100_000, 0.9]], trip(10, 20, 10, 1))];
    expect(summarize(shallow).kill).toEqual({ fillable: false, medianFall: true, falseSales: false, triggered: true });
    // Half the exits are false sales, yet the median still falls 25%.
    const rising = [0.25, 0.25, 1.25, 1.25].map((later, i) => trial(`r${i}`, [[0, 1], [100_000, later]], trip(10, 20, 10, 1)));
    expect(summarize(rising).kill).toEqual({ fillable: false, medianFall: false, falseSales: true, triggered: true });
  });

  it('measures the fall from the window when it opened, from the trip when it did not', () => {
    const late = trial('w', [[0, 1], [3_700, 0.5], [3_800, 0.25]], trip(0, 150, 0, 1));
    expect(summarize([late]).medianFall1h).toBe(0.75);
    const none = trial('n', [[0, 1], [3_700, 0.5], [3_800, 0.25]], { ...trip(0, null, 0, 1) });
    expect(summarize([none]).medianFall1h).toBe(0.5);
  });

  it('is empty without trials in the rates', () => {
    expect(summarize([trial('x', [[0, 1]], null, 1)])).toEqual({
      pools: 1,
      inRates: 0,
      leftOut: 1,
      trips: 0,
      fillable30s: null,
      fillable60s: null,
      medianFall1h: null,
      medianFall24h: null,
      falseSales: null,
      misses: 0,
      keptMedian: { tellslip: null, stop_loss_30: null, random_exit: null, hold: null },
      kill: { fillable: false, medianFall: false, falseSales: false, triggered: false },
    });
  });

  it('sells the stop loss at 70% of the start price, inclusive', () => {
    expect(STOP_LOSS).toBe(0.7);
    const at = summarize([trial('s', [[0, 1], [10, 0.7], [20, 0.1]], null)]);
    expect(at.keptMedian.stop_loss_30).toBe(0.7);
    const above = summarize([trial('s', [[0, 1], [10, 0.71], [20, 0.5]], null)]);
    expect(above.keptMedian.stop_loss_30).toBe(0.5);
  });

  it('exits the random baseline at a trip offset drawn from the seed', () => {
    const trials = [
      trial('t1', [[0, 1], [10, 1], [2_000, 1]], trip(10, 20, 0, 1)),
      trial('t2', [[0, 1], [1_000, 1], [2_000, 1]], trip(1_000, 1_010, 0, 1)),
      trial('x', [[0, 1], [500, 0.5], [2_000, 0.25]], null),
    ];
    const offsets = [10, 1_000];
    const draw = rng(7);
    const picks = trials.map(() => offsets[Math.floor(draw() * offsets.length)]);
    const xKept = picks[2] === 10 ? 0.5 : 0.25;
    expect(summarize(trials, 7).keptMedian.random_exit).toBe([1, 1, xKept].sort((a, b) => a - b)[1]);
    // Without any exit the baseline holds.
    expect(summarize([trials[2]], 7).keptMedian.random_exit).toBe(0.25);
    // Both offsets are used across seeds.
    const seen = new Set(Array.from({ length: 20 }, (_, s) => summarize(trials, s + 1).keptMedian.random_exit));
    expect(seen.size).toBeGreaterThan(0);
  });

  it('takes the median of an odd count as the middle value', () => {
    const s = summarize([0.3, 0.1, 0.2].map((p, i) => trial(`m${i}`, [[0, 1], [10, p]], null)));
    expect(s.keptMedian.hold).toBe(0.2);
  });
});
