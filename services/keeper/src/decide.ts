// What to send for one guard, from the same reads the program makes. The
// program checks everything again, so a wrong decision costs a failed
// transaction, never a wrong sale.
import {
  type Checkpoint,
  type Config,
  type Guard,
  type Reading,
  STATUS_TRIPPED,
  amountOut,
  condition,
  floorOut,
  since,
} from '@tellslip/sdk';

export type TokenAccountView = { amount: bigint; delegate: string | null; delegatedAmount: bigint };

export type GuardState = {
  guardAddress: string;
  guard: Guard;
  /** Balances of `guard.watched`, in order; a missing account is 0. */
  balances: bigint[];
  lpNow: bigint;
  ownerTokenAccount: TokenAccountView | null;
  checkpoints: Checkpoint[];
  checkpointCount: number;
  /** Current reserves the pool prices with. */
  reserves: { base: bigint; quote: bigint };
  /** Pool fee taken from the input, in basis points. */
  feeBps: bigint;
};

export type Decision =
  | { kind: 'none'; reason: string }
  | { kind: 'expire' }
  | { kind: 'trip'; reason: 'start' | 'advance' | 'clear' }
  | { kind: 'observe'; reason: 'checkpoints' | 'price' }
  | { kind: 'sell'; amount: bigint; floor: bigint; expected: bigint };

export function readings(g: GuardState): Reading[] {
  return g.guard.watched.map((w, i) => ({ class: w.class, baseline: w.baseline, now: g.balances[i] ?? 0n }));
}

export function decide(g: GuardState, config: Config, slot: bigint, nowSecs: bigint, seller: string): Decision {
  const { guard } = g;
  if (nowSecs >= guard.expiresAt) return { kind: 'expire' };
  const holds = condition(readings(g), guard.lpBaseline, guard.lpBaseline === 0n ? 0n : g.lpNow);
  const tripped = guard.status === STATUS_TRIPPED;

  if (!holds) {
    // A trip call puts a held or tripped guard back to armed.
    return guard.conditionSince !== 0n || tripped ? { kind: 'trip', reason: 'clear' } : { kind: 'none', reason: 'quiet' };
  }
  if (!tripped) {
    if (guard.conditionSince === 0n) return { kind: 'trip', reason: 'start' };
    const due = guard.conditionSince + BigInt(config.holdSlots);
    return slot >= due ? { kind: 'trip', reason: 'advance' } : { kind: 'none', reason: 'holding' };
  }

  const window = guard.trippedSlot + BigInt(config.keeperWindowSlots);
  if (slot < window && !config.keepers.includes(seller as never)) return { kind: 'none', reason: 'keeper window' };
  const ota = g.ownerTokenAccount;
  if (!ota || ota.delegate !== g.guardAddress) return { kind: 'none', reason: 'approval revoked' };
  const amount = [guard.amount, ota.delegatedAmount, ota.amount].reduce((a, b) => (b < a ? b : a));
  if (amount === 0n) return { kind: 'none', reason: 'nothing to sell' };

  const floor = floorOut(since(g.checkpoints, g.checkpointCount, guard.trippedSlot), amount);
  if (floor === null) return { kind: 'observe', reason: 'checkpoints' };
  const afterFee = amount - (amount * g.feeBps) / 10_000n;
  const expected = amountOut(g.reserves.base, g.reserves.quote, afterFee);
  // Below the floor the pool refuses; another checkpoint lowers the average.
  if (expected < floor) return { kind: 'observe', reason: 'price' };
  return { kind: 'sell', amount, floor, expected };
}
