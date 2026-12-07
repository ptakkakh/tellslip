// What an armed guard is watching, read for its screen: each wallet's balance
// against its baseline, and how close each rule of the trigger is
// (docs/program.md, The trigger). The program decides; this only shows it.
import { type Address, type Rpc, type SolanaRpcApi, getBase64Encoder } from '@solana/kit'
import {
  BPS,
  CLASS_INSIDER,
  EARLY_EXITS_NEEDED,
  EARLY_EXIT_BPS,
  EARLY_FALL_BPS,
  INSIDER_FALL_BPS,
  type Guard,
  STATUS_TRIPPED,
  tokenAmount,
} from '@tellslip/sdk'

import { dayMonth } from './format'

const b64 = getBase64Encoder()

export type WatchedRow = { account: Address; class: number; baseline: bigint; now: bigint; changeBps: bigint }
export type Progress = {
  rows: WatchedRow[]
  /** How far the insiders' summed balance fell, in bps of their baseline. */
  insidersFellBps: bigint
  /** Early buyers who sold at least 90% of their baseline. */
  earlyExits: number
  /** How far the early buyers' summed balance fell, in bps of their baseline. */
  earlyFellBps: bigint
  insiders: number
  early: number
}

/** Change in bps from `base` to `now`: negative when it fell. Zero for an empty baseline. */
export function changeBps(base: bigint, now: bigint): bigint {
  return base === 0n ? 0n : ((now - base) * BPS) / base
}

const fellBps = (base: bigint, now: bigint) => {
  const c = changeBps(base, now)
  // Stryker disable next-line EqualityOperator: at zero both sides return zero
  return c < 0n ? -c : 0n
}

export function progress(watched: Guard['watched'], now: bigint[]): Progress {
  const rows = watched.map((w, i) => ({ account: w.account, class: w.class, baseline: w.baseline, now: now[i] ?? 0n, changeBps: changeBps(w.baseline, now[i] ?? 0n) }))
  // Stryker disable next-line ArithmeticOperator: negating both sums leaves the ratio as it is
  const sum = (rs: WatchedRow[], k: 'baseline' | 'now') => rs.reduce((s, r) => s + r[k], 0n)
  const ins = rows.filter((r) => r.class === CLASS_INSIDER)
  const early = rows.filter((r) => r.class !== CLASS_INSIDER)
  return {
    rows,
    insidersFellBps: fellBps(sum(ins, 'baseline'), sum(ins, 'now')),
    earlyExits: early.filter((r) => fellBps(r.baseline, r.now) >= EARLY_EXIT_BPS).length,
    earlyFellBps: fellBps(sum(early, 'baseline'), sum(early, 'now')),
    insiders: ins.length,
    early: early.length,
  }
}

/** The trigger's rules as lines for the guard screen, each with how close it is. */
export function ruleLines(p: Progress): { label: string; value: string; near: boolean }[] {
  const pct = (bps: bigint) => `${Number(bps) / 100}%`
  const lines = []
  if (p.insiders > 0) {
    lines.push({ label: 'Insiders', value: `Down ${pct(p.insidersFellBps)} of the ${pct(INSIDER_FALL_BPS)} that sets it off`, near: p.insidersFellBps * 2n >= INSIDER_FALL_BPS })
  }
  if (p.early > 0) {
    lines.push({ label: 'Early exits', value: `${p.earlyExits} of the ${EARLY_EXITS_NEEDED} that set it off`, near: p.earlyExits > 0 })
    lines.push({ label: 'Early buyers', value: `Down ${pct(p.earlyFellBps)} of the ${pct(EARLY_FALL_BPS)} that sets it off`, near: p.earlyFellBps * 2n >= EARLY_FALL_BPS })
  }
  return lines
}

/** Whole days left until `expiresAt` (unix seconds), rounded down, never below zero. */
export function daysLeft(expiresAt: bigint, nowSecs = Date.now() / 1000): number {
  return Math.max(0, Math.floor((Number(expiresAt) - nowSecs) / 86_400))
}

/**
 * What the orange block says under its number: a label above it and plain
 * facts below it, with no sentence built around them.
 */
export function blockState(guards: Guard[]): { label: string; selling: boolean; facts: string[] } {
  if (!guards.length) return { label: 'Guarded', selling: false, facts: ['Nothing armed'] }
  const selling = guards.filter((g) => g.status === STATUS_TRIPPED).length
  if (selling) return { label: 'Selling', selling: true, facts: [selling === 1 ? 'A guard is selling' : `${selling} guards are selling`] }
  const wallets = guards.reduce((n, g) => n + g.watched.length, 0)
  const ends = Math.min(...guards.map((g) => Number(g.expiresAt)))
  return {
    label: 'Guarded',
    selling: false,
    facts: [...(guards.length > 1 ? [`${guards.length} guards`] : []), `${wallets} wallets watched`, `ends ${dayMonth(ends * 1000)}`],
  }
}

/** Current balances of the watched accounts; a closed account counts as zero. */
export async function watchedNow(rpc: Rpc<SolanaRpcApi>, guard: Guard): Promise<bigint[]> {
  if (!guard.watched.length) return []
  const { value } = await rpc
    .getMultipleAccounts(
      guard.watched.map((w) => w.account),
      { encoding: 'base64', commitment: 'confirmed' },
    )
    .send()
  return value.map((a) => (a ? tokenAmount(new Uint8Array(b64.encode(a.data[0]))) : 0n))
}

/**
 * The header's number: the armed amount and its symbol when every guard is on
 * one coin, else how many guards. Amounts are in base units of `decimals`.
 */
export function headline(guards: Guard[], symbolOf: (mint: Address) => string, fmt: (v: bigint) => string): { amount: string; unit: string } {
  if (!guards.length) return { amount: '0', unit: 'tokens' }
  const mints = new Set(guards.map((g) => g.mint))
  if (mints.size > 1) return { amount: String(guards.length), unit: 'guards' }
  return { amount: fmt(guards.reduce((n, g) => n + g.amount, 0n)), unit: symbolOf(guards[0].mint) }
}
