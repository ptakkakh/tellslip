// Mirrors programs/tellslip/src/math.rs: the trigger, the hold and the floor.
// The keeper replays these to decide when to send `trip` and `sell`, and the
// app shows the floor from them. Integer math in bigint, like the program.
import {
  BPS,
  CLASS_INSIDER,
  EARLY_EXIT_BPS,
  EARLY_EXITS_NEEDED,
  EARLY_FALL_BPS,
  FLOOR_BPS,
  INSIDER_FALL_BPS,
  LP_FALL_BPS,
  MIN_CHECKPOINTS,
  ONE_SHOT_MIN_PRICE_BPS,
  STATUS_ARMED,
  STATUS_TRIPPED,
} from './constants';
import type { Checkpoint } from './generated';

export type Reading = { class: number; baseline: bigint; now: bigint };
export type Hold = { status: number; conditionSince: bigint; trippedSlot: bigint };

/** Constant-product output for `amountIn` into the given reserves. */
export function amountOut(reserveIn: bigint, reserveOut: bigint, amountIn: bigint): bigint {
  const denom = reserveIn + amountIn;
  return denom === 0n ? 0n : (reserveOut * amountIn) / denom;
}

/**
 * The share of today's price, in bps, left after `sold` tokens go into a
 * constant-product pool holding `base` of them in one swap: (base / (base +
 * sold))². Fees are left out, which overstates the drop slightly. The ratio
 * is taken to the millionth, so the result lands on every bps, 50% included.
 */
export function priceAfterBps(base: bigint, sold: bigint): bigint {
  const PPM = 1_000_000n;
  const total = base + sold;
  if (total === 0n) return BPS;
  const r = (base * PPM) / total;
  return (r * r) / ((PPM * PPM) / BPS);
}

/** The one-shot gate: the insider cluster selling everything at once keeps at least half the price. */
export function oneShotOk(base: bigint, insiders: bigint): boolean {
  return priceAfterBps(base, insiders) >= ONE_SHOT_MIN_PRICE_BPS;
}

/** `value` is at or below `baseline` reduced by `fallBps`. */
function fell(value: bigint, baseline: bigint, fallBps: bigint): boolean {
  return baseline > 0n && value * BPS <= baseline * (BPS - fallBps);
}

/** The trigger condition (docs/program.md, The trigger). */
export function condition(readings: Reading[], lpBaseline: bigint, lpNow: bigint): boolean {
  let insBase = 0n;
  let insNow = 0n;
  let earlyBase = 0n;
  let earlyNow = 0n;
  let exits = 0;
  for (const r of readings) {
    if (r.class === CLASS_INSIDER) {
      insBase += r.baseline;
      insNow += r.now;
    } else {
      earlyBase += r.baseline;
      earlyNow += r.now;
      if (fell(r.now, r.baseline, EARLY_EXIT_BPS)) exits += 1;
    }
  }
  return (
    fell(insNow, insBase, INSIDER_FALL_BPS) ||
    exits >= EARLY_EXITS_NEEDED ||
    fell(earlyNow, earlyBase, EARLY_FALL_BPS) ||
    fell(lpNow, lpBaseline, LP_FALL_BPS)
  );
}

/** Advances the hold: trips once the condition held for `holdSlots`. */
export function step(prev: Hold, holds: boolean, slot: bigint, holdSlots: bigint): Hold {
  if (!holds) return { status: STATUS_ARMED, conditionSince: 0n, trippedSlot: 0n };
  if (prev.status === STATUS_TRIPPED) return prev;
  const since = prev.conditionSince === 0n ? slot : prev.conditionSince;
  return slot >= since + holdSlots
    ? { status: STATUS_TRIPPED, conditionSince: since, trippedSlot: slot }
    : { status: STATUS_ARMED, conditionSince: since, trippedSlot: 0n };
}

/** Checkpoints taken at or after `slot` (the program's `Watch::since`). */
export function since(checkpoints: Checkpoint[], count: number, slot: bigint): Checkpoint[] {
  return checkpoints.slice(0, count).filter((c) => c.slot >= slot && c.slot !== 0n);
}

/** Minimum accepted output, or null with fewer than 3 checkpoints. */
export function floorOut(checkpoints: Checkpoint[], amount: bigint): bigint | null {
  const n = BigInt(checkpoints.length);
  if (checkpoints.length < MIN_CHECKPOINTS) return null;
  let base = 0n;
  let quote = 0n;
  for (const c of checkpoints) {
    base += c.base;
    quote += c.quote;
  }
  const fair = amountOut(base / n, quote / n, amount);
  return (fair * FLOOR_BPS) / BPS;
}
