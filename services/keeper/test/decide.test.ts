import { describe, expect, it } from 'vitest';
import { type Address } from '@solana/kit';
import { type Config, type Guard, CLASS_EARLY, CLASS_INSIDER, STATUS_ARMED, STATUS_TRIPPED } from '@tellslip/sdk';

import { type GuardState, decide } from '../src/decide';

const A = (s: string) => s.padEnd(32, '1') as Address;
const GUARD = A('Guard');
const KEEPER = A('Keeper');

const config = { keepers: [KEEPER], holdSlots: 50, keeperWindowSlots: 75 } as unknown as Config;

function state(over: Partial<Guard> = {}, rest: Partial<GuardState> = {}): GuardState {
  const guard = {
    amount: 1_000n,
    expiresAt: 10_000n,
    lpBaseline: 0n,
    status: STATUS_ARMED,
    conditionSince: 0n,
    trippedSlot: 0n,
    watched: [
      { account: A('Insider'), class: CLASS_INSIDER, baseline: 100n },
      { account: A('Early'), class: CLASS_EARLY, baseline: 100n },
    ],
    ...over,
  } as unknown as Guard;
  return {
    guardAddress: GUARD,
    guard,
    balances: [100n, 100n],
    lpNow: 0n,
    ownerTokenAccount: { amount: 1_000n, delegate: GUARD, delegatedAmount: 1_000n },
    checkpoints: [],
    checkpointCount: 0,
    reserves: { base: 1_000_000n, quote: 1_000_000n },
    feeBps: 25n,
    ...rest,
  };
}

const cps = (slot: bigint, n: number, base = 1_000_000n, quote = 1_000_000n) =>
  Array.from({ length: n }, (_, i) => ({ slot: slot + BigInt(i), base, quote }));

describe('decide', () => {
  it('does nothing while the watched wallets hold', () => {
    expect(decide(state(), config, 100n, 0n, KEEPER)).toEqual({ kind: 'none', reason: 'quiet' });
  });

  it('starts the hold when insiders fall 25%', () => {
    expect(decide(state({}, { balances: [75n, 100n] }), config, 100n, 0n, KEEPER)).toEqual({ kind: 'trip', reason: 'start' });
  });

  it('waits out the hold, then trips', () => {
    const s = state({ conditionSince: 100n }, { balances: [70n, 100n] });
    expect(decide(s, config, 149n, 0n, KEEPER).kind).toBe('none');
    expect(decide(s, config, 150n, 0n, KEEPER)).toEqual({ kind: 'trip', reason: 'advance' });
  });

  it('clears a hold once the condition stops', () => {
    expect(decide(state({ conditionSince: 100n }), config, 120n, 0n, KEEPER)).toEqual({ kind: 'trip', reason: 'clear' });
    expect(decide(state({ status: STATUS_TRIPPED, trippedSlot: 150n }), config, 160n, 0n, KEEPER)).toEqual({ kind: 'trip', reason: 'clear' });
  });

  it('observes until 3 checkpoints follow the trip', () => {
    const s = state({ status: STATUS_TRIPPED, trippedSlot: 200n, conditionSince: 100n }, { balances: [0n, 100n], checkpoints: cps(190n, 12), checkpointCount: 12 });
    expect(decide(s, config, 205n, 0n, KEEPER)).toEqual({ kind: 'observe', reason: 'checkpoints' });
  });

  it('sells when the pool pays at least the floor', () => {
    const s = state({ status: STATUS_TRIPPED, trippedSlot: 200n, conditionSince: 100n }, { balances: [0n, 100n], checkpoints: cps(200n, 3), checkpointCount: 3 });
    const d = decide(s, config, 210n, 0n, KEEPER);
    expect(d.kind).toBe('sell');
    if (d.kind === 'sell') {
      expect(d.amount).toBe(1_000n);
      expect(d.expected).toBeGreaterThanOrEqual(d.floor);
    }
  });

  it('waits when a dump pushed the price under the floor', () => {
    const s = state(
      { status: STATUS_TRIPPED, trippedSlot: 200n, conditionSince: 100n },
      { balances: [0n, 100n], checkpoints: cps(200n, 3), checkpointCount: 3, reserves: { base: 2_000_000n, quote: 500_000n } },
    );
    expect(decide(s, config, 210n, 0n, KEEPER)).toEqual({ kind: 'observe', reason: 'price' });
  });

  it('sells no more than the approval and the balance', () => {
    const s = state(
      { status: STATUS_TRIPPED, trippedSlot: 200n, conditionSince: 100n },
      { balances: [0n, 100n], checkpoints: cps(200n, 3), checkpointCount: 3, ownerTokenAccount: { amount: 400n, delegate: GUARD, delegatedAmount: 700n } },
    );
    const d = decide(s, config, 210n, 0n, KEEPER);
    expect(d.kind === 'sell' && d.amount).toBe(400n);
  });

  it('leaves a guard whose approval the owner revoked', () => {
    const s = state({ status: STATUS_TRIPPED, trippedSlot: 200n, conditionSince: 100n }, { balances: [0n, 100n], ownerTokenAccount: { amount: 1_000n, delegate: null, delegatedAmount: 0n } });
    expect(decide(s, config, 210n, 0n, KEEPER)).toEqual({ kind: 'none', reason: 'approval revoked' });
  });

  it('a key that is not a keeper waits for the window to pass', () => {
    const s = state({ status: STATUS_TRIPPED, trippedSlot: 200n, conditionSince: 100n }, { balances: [0n, 100n], checkpoints: cps(200n, 3), checkpointCount: 3 });
    expect(decide(s, config, 274n, 0n, A('Other')).kind).toBe('none');
    expect(decide(s, config, 275n, 0n, A('Other')).kind).toBe('sell');
  });

  it('expires after 30 days', () => {
    expect(decide(state(), config, 100n, 10_000n, KEEPER)).toEqual({ kind: 'expire' });
  });

  it('trips on two early buyers out', () => {
    const s = state({ watched: [
      { account: A('E1'), class: CLASS_EARLY, baseline: 100n },
      { account: A('E2'), class: CLASS_EARLY, baseline: 100n },
      { account: A('E3'), class: CLASS_EARLY, baseline: 100n },
    ] as never }, { balances: [10n, 0n, 100n] });
    expect(decide(s, config, 100n, 0n, KEEPER)).toEqual({ kind: 'trip', reason: 'start' });
  });
});
