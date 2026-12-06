import { describe, expect, it } from 'vitest';
import { CLASS_EARLY, CLASS_INSIDER } from '@tellslip/sdk';

import { type Sample, replay } from '../src/shadow/replay';
import { type Trial, summarize } from '../src/shadow/summary';
import { type Candidate, selectWatchList } from '../src/shadow/watchlist';

const c = (account: string, balance: bigint, over: Partial<Candidate> = {}): Candidate => ({ account, owner: `w${account}`, balance, ...over });

describe('watch list', () => {
  it('takes at most 4 insiders and 8 early buyers, largest first', () => {
    const cands = [
      ...Array.from({ length: 6 }, (_, i) => c(`i${i}`, BigInt(100 + i), { insider: 'first_slots' })),
      ...Array.from({ length: 10 }, (_, i) => c(`e${i}`, BigInt(50 + i), { topHolder: true, firstBuySecs: 60, firstBuyPrice: 1 })),
    ];
    const list = selectWatchList(cands, 1);
    expect(list.filter((w) => w.class === CLASS_INSIDER).map((w) => w.account)).toEqual(['i5', 'i4', 'i3', 'i2']);
    expect(list.filter((w) => w.class === CLASS_EARLY)).toHaveLength(8);
    expect(list[4].account).toBe('e9');
  });

  it('leaves out late, expensive, excluded and empty accounts', () => {
    const list = selectWatchList(
      [
        c('late', 9n, { topHolder: true, firstBuySecs: 1801, firstBuyPrice: 1 }),
        c('dear', 9n, { topHolder: true, firstBuySecs: 10, firstBuyPrice: 2.01 }),
        c('pool', 9n, { topHolder: true, firstBuySecs: 0, firstBuyPrice: 1, excluded: true }),
        c('empty', 0n, { insider: 'creator' }),
        c('ok', 1n, { topHolder: true, firstBuySecs: 1800, firstBuyPrice: 2, fromCoinGecko: true }),
      ],
      1,
    );
    expect(list.map((w) => w.account)).toEqual(['ok']);
    expect(list[0].fromCoinGecko).toBe(true);
  });
});

const sample = (slot: number, ins: bigint, base = 1_000_000n, quote = 1_000_000n): Sample => ({
  slot: BigInt(slot),
  t: slot / 2,
  balances: [ins, 100n],
  base,
  quote,
  lp: 0n,
});
const watched = [
  { account: 'a', owner: 'o', class: CLASS_INSIDER, baseline: 100n, source: 'creator', fromCoinGecko: false },
  { account: 'b', owner: 'o', class: CLASS_EARLY, baseline: 100n, source: 'early_buyer', fromCoinGecko: false },
];

describe('replay', () => {
  it('trips after the hold and fills at the floor', () => {
    const samples = [sample(0, 100n), sample(10, 70n), sample(40, 70n), sample(60, 70n), sample(70, 70n), sample(80, 70n)];
    const trip = replay(watched, samples, 50n, 1_000n)!;
    expect(trip.slot).toBe(60n);
    expect(trip.floor).not.toBeNull();
    expect(trip.fillSecs).toBe(0);
  });

  it('does not trip on a dip shorter than the hold', () => {
    const samples = [sample(0, 100n), sample(10, 70n), sample(30, 100n), sample(70, 70n), sample(90, 70n)];
    expect(replay(watched, samples, 50n, 1_000n)).toBeNull();
  });

  it('records no fill when the price stays under the floor', () => {
    const samples = [sample(0, 100n), sample(10, 70n), sample(60, 70n), sample(61, 70n), sample(62, 70n), sample(63, 70n, 4_000_000n, 250_000n)];
    const trip = replay(watched, samples, 50n, 1_000n)!;
    expect(trip.fillSecs).toBe(0);
    const worse = [sample(0, 100n), sample(10, 70n), sample(60, 70n, 1_000_000n, 1_000_000n), sample(61, 70n, 2_000_000n, 500_000n), sample(62, 70n, 2_000_000n, 500_000n), sample(63, 70n, 4_000_000n, 250_000n)];
    expect(replay(watched, worse, 50n, 1_000n)!.fillSecs).toBeNull();
  });
});

describe('summary', () => {
  const trial = (pool: string, prices: number[], trip: Trial['trip']): Trial => ({
    pool,
    mint: pool,
    watched: 3,
    startT: 0,
    startPrice: prices[0],
    prices: prices.map((price, i) => ({ t: i * 3600, price })),
    trip,
  });

  it('measures fills, falls, false sales and misses, and applies the kill rule', () => {
    const s = summarize([
      trial('good', [1, 0.9, 0.3, 0.1], { slot: 1n, t: 3600, floor: 1n, windowT: 3600, fillSecs: 10, exitPrice: 0.9 }),
      trial('false', [1, 0.9, 1.5, 2], { slot: 1n, t: 3600, floor: 1n, windowT: 3600, fillSecs: 90, exitPrice: 0.9 }),
      trial('miss', [1, 0.5, 0.1, 0.05], null),
      { ...trial('thin', [1, 1], null), watched: 1 },
    ]);
    expect(s.pools).toBe(4);
    expect(s.inRates).toBe(3);
    expect(s.trips).toBe(2);
    expect(s.fillable30s).toBe(0.5);
    expect(s.fillable60s).toBe(0.5);
    expect(s.falseSales).toBe(0.5);
    expect(s.misses).toBe(1);
    expect(s.kill.fillable).toBe(true);
    expect(s.kill.falseSales).toBe(true);
    expect(s.kill.triggered).toBe(true);
  });
});
