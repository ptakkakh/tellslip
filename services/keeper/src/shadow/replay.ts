// Replays the rule over recorded samples: the same condition, hold and floor
// as the program (via @tellslip/sdk), with no transaction sent.
import { type Checkpoint, STATUS_ARMED, STATUS_TRIPPED, amountOut, condition, floorOut, step } from '@tellslip/sdk';

import type { Watched } from './watchlist';

export type Sample = {
  slot: bigint;
  /** Unix seconds. */
  t: number;
  balances: bigint[];
  base: bigint;
  quote: bigint;
  lp: bigint;
};

export type Trip = {
  slot: bigint;
  t: number;
  /** Floor for `amount` once 3 checkpoints followed the trip; null if the run ended first. */
  floor: bigint | null;
  windowT: number | null;
  /** Seconds from the window opening until the pool paid at least the floor; null if never. */
  fillSecs: number | null;
  exitPrice: number | null;
};

export const price = (s: Pick<Sample, 'base' | 'quote'>) => (s.base === 0n ? 0 : Number(s.quote) / Number(s.base));

/**
 * `amount` is the token amount a guard would sell; `lpBaseline` 0 leaves LP
 * out, as the program does for pools without LP to watch.
 */
export function replay(watched: Watched[], samples: Sample[], holdSlots: bigint, amount: bigint, lpBaseline = 0n): Trip | null {
  let hold = { status: STATUS_ARMED, conditionSince: 0n, trippedSlot: 0n };
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const readings = watched.map((w, j) => ({ class: w.class, baseline: w.baseline, now: s.balances[j] ?? 0n }));
    const holds = condition(readings, lpBaseline, lpBaseline === 0n ? 0n : s.lp);
    hold = step(hold, holds, s.slot, holdSlots);
    if (hold.status !== STATUS_TRIPPED) continue;

    const after = samples.slice(i);
    const checkpoints: Checkpoint[] = after.slice(0, 3).map((x) => ({ slot: x.slot, base: x.base, quote: x.quote }));
    const floor = floorOut(checkpoints, amount);
    const trip: Trip = { slot: s.slot, t: s.t, floor, windowT: null, fillSecs: null, exitPrice: null };
    if (floor === null) return trip;
    const opened = after[2];
    trip.windowT = opened.t;
    for (const x of after.slice(2)) {
      // The sale also needs the condition to still hold, as the program checks.
      const r = watched.map((w, j) => ({ class: w.class, baseline: w.baseline, now: x.balances[j] ?? 0n }));
      if (!condition(r, lpBaseline, lpBaseline === 0n ? 0n : x.lp)) continue;
      if (amountOut(x.base, x.quote, amount) >= floor) {
        trip.fillSecs = x.t - opened.t;
        trip.exitPrice = price(x);
        break;
      }
    }
    return trip;
  }
  return null;
}
