// The same vectors as the Rust unit tests in programs/tellslip/src/math.rs.
import { describe, expect, it } from 'vitest';

import { CLASS_EARLY, CLASS_INSIDER, STATUS_ARMED, STATUS_TRIPPED } from '../src/constants';
import { amountOut, condition, floorOut, since, step } from '../src/math';

const r = (cls: number, baseline: number, now: number) => ({ class: cls, baseline: BigInt(baseline), now: BigInt(now) });

describe('condition', () => {
  it('insiders trip at a 25% fall, summed across the class', () => {
    expect(condition([r(CLASS_INSIDER, 1000, 751)], 0n, 0n)).toBe(false);
    expect(condition([r(CLASS_INSIDER, 1000, 750)], 0n, 0n)).toBe(true);
    expect(condition([r(CLASS_INSIDER, 600, 300), r(CLASS_INSIDER, 400, 400)], 0n, 0n)).toBe(true);
  });

  it('a closed account counts as zero', () => {
    expect(condition([r(CLASS_INSIDER, 1000, 0)], 0n, 0n)).toBe(true);
  });

  it('early buyers need two exits', () => {
    const one = [r(CLASS_EARLY, 100, 5), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100)];
    expect(condition(one, 0n, 0n)).toBe(false);
    const two = [r(CLASS_EARLY, 100, 10), r(CLASS_EARLY, 100, 0), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100)];
    expect(condition(two, 0n, 0n)).toBe(true);
  });

  it('the early class trips at half', () => {
    expect(condition([r(CLASS_EARLY, 100, 50), r(CLASS_EARLY, 100, 50)], 0n, 0n)).toBe(true);
    expect(condition([r(CLASS_EARLY, 100, 51), r(CLASS_EARLY, 100, 50)], 0n, 0n)).toBe(false);
  });

  it('buying more does not trip', () => {
    expect(condition([r(CLASS_INSIDER, 1000, 5000), r(CLASS_EARLY, 100, 200)], 0n, 0n)).toBe(false);
  });

  it('LP trips at 20%', () => {
    expect(condition([], 1000n, 801n)).toBe(false);
    expect(condition([], 1000n, 800n)).toBe(true);
    expect(condition([], 0n, 0n)).toBe(false);
  });
});

describe('step', () => {
  it('needs the full window and clears on a transfer back', () => {
    const armed = { status: STATUS_ARMED, conditionSince: 0n, trippedSlot: 0n };
    let h = step(armed, true, 100n, 50n);
    expect(h).toEqual({ status: STATUS_ARMED, conditionSince: 100n, trippedSlot: 0n });
    h = step(h, true, 149n, 50n);
    expect(h.status).toBe(STATUS_ARMED);
    h = step(h, true, 150n, 50n);
    expect(h).toEqual({ status: STATUS_TRIPPED, conditionSince: 100n, trippedSlot: 150n });
    expect(step(h, false, 151n, 50n)).toEqual(armed);
  });
});

describe('floor', () => {
  const cp = (slot: number) => ({ slot: BigInt(slot), base: 1_000_000n, quote: 100_000n });

  it('is 94% of fair output at the averaged reserves', () => {
    expect(amountOut(1_000_000n, 100_000n, 10_000n)).toBe(990n);
    expect(floorOut([cp(10), cp(11), cp(12)], 10_000n)).toBe((990n * 9_400n) / 10_000n);
    expect(floorOut([cp(10), cp(11)], 10_000n)).toBeNull();
  });

  it('uses only checkpoints from the trip on', () => {
    const ring = [cp(5), cp(10), cp(11), { slot: 0n, base: 0n, quote: 0n }];
    expect(since(ring, 3, 10n).map((c) => c.slot)).toEqual([10n, 11n]);
  });
});
