import { type Address, getBase64Decoder } from '@solana/kit'
import { CLASS_EARLY, CLASS_INSIDER, type Guard, STATUS_ARMED, STATUS_TRIPPED } from '@tellslip/sdk'
import { describe, expect, it } from 'vitest'

import { changeBps, daysLeft, headline, progress, blockState, ruleLines, watchedNow } from '../src/tellslip/watch'

const A = 'So11111111111111111111111111111111111111112' as Address
const w = (cls: number, baseline: bigint) => ({ account: A, class: cls, baseline })
const guard = (status: number, n: number) => ({ status, watched: Array.from({ length: n }, () => w(CLASS_INSIDER, 1n)) }) as unknown as Guard

describe('changeBps', () => {
  it('is negative when the balance fell and zero for an empty baseline', () => {
    expect(changeBps(1000n, 750n)).toBe(-2500n)
    expect(changeBps(1000n, 1500n)).toBe(5000n)
    expect(changeBps(0n, 5n)).toBe(0n)
  })
})

describe('progress', () => {
  it('sums each class and counts early exits of at least 90%', () => {
    const p = progress([w(CLASS_INSIDER, 600n), w(CLASS_INSIDER, 400n), w(CLASS_EARLY, 100n), w(CLASS_EARLY, 100n), w(CLASS_EARLY, 0n)], [300n, 400n, 10n, 11n, 0n])
    expect(p.insiders).toBe(2)
    expect(p.early).toBe(3)
    expect(p.insidersFellBps).toBe(3000n)
    expect(p.earlyExits).toBe(1)
    expect(p.earlyFellBps).toBe(8950n)
    // an empty baseline is never an exit
    expect(progress([w(CLASS_EARLY, 0n)], [0n]).earlyExits).toBe(0)
    expect(p.rows[0]).toEqual({ account: A, class: CLASS_INSIDER, baseline: 600n, now: 300n, changeBps: -5000n })
  })

  it('counts a missing balance as zero and a rise as no fall', () => {
    const p = progress([w(CLASS_INSIDER, 100n), w(CLASS_EARLY, 100n)], [200n])
    expect(p.insidersFellBps).toBe(0n)
    expect(p.rows[1].now).toBe(0n)
    expect(p.earlyExits).toBe(1)
    expect(p.earlyFellBps).toBe(10000n)
  })
})

describe('ruleLines', () => {
  it('shows one line for insiders and two for early buyers, marking the ones half way there', () => {
    const lines = ruleLines(progress([w(CLASS_INSIDER, 100n), w(CLASS_EARLY, 100n)], [88n, 100n]))
    expect(lines).toEqual([
      { label: 'Insiders', value: 'Down 12% of the 25% that sets it off', near: false },
      { label: 'Early exits', value: '0 of the 2 that set it off', near: false },
      { label: 'Early buyers', value: 'Down 0% of the 50% that sets it off', near: false },
    ])
    const near = ruleLines(progress([w(CLASS_INSIDER, 1000n), w(CLASS_EARLY, 100n)], [875n, 50n]))
    expect(near.map((l) => l.near)).toEqual([true, false, true])
    expect(ruleLines(progress([w(CLASS_EARLY, 100n)], [5n]))[0]).toEqual({ label: 'Early exits', value: '1 of the 2 that set it off', near: true })
    // exactly half way counts as near
    expect(ruleLines(progress([w(CLASS_EARLY, 1000n)], [750n]))[1].near).toBe(true)
    expect(ruleLines(progress([w(CLASS_INSIDER, 1000n)], [875n]))[0].near).toBe(true)
  })

  it('leaves out a class with no wallets', () => {
    expect(ruleLines(progress([w(CLASS_INSIDER, 100n)], [100n])).map((l) => l.label)).toEqual(['Insiders'])
    expect(ruleLines(progress([], []))).toEqual([])
  })

  it('shows fractions of a percent', () => {
    expect(ruleLines(progress([w(CLASS_INSIDER, 10000n)], [9875n]))[0].value).toBe('Down 1.25% of the 25% that sets it off')
  })
})

describe('daysLeft', () => {
  it('rounds down to whole days and never goes below zero', () => {
    expect(daysLeft(86_400n * 30n, 0)).toBe(30)
    expect(daysLeft(86_400n * 2n - 1n, 0)).toBe(1)
    expect(daysLeft(86_400n, 86_400)).toBe(0)
    expect(daysLeft(10n, 100)).toBe(0)
  })

  it('counts from now by default', () => {
    const now = Math.floor(Date.now() / 1000)
    expect(daysLeft(BigInt(now + 86_400 * 3 + 60))).toBe(3)
  })
})

describe('blockState', () => {
  const g = (status: number, n: number, expiresAt: bigint) => ({ ...guard(status, n), expiresAt }) as unknown as Guard
  const jan6 = BigInt(Math.floor(new Date(2027, 0, 6, 12, 0).getTime() / 1000))
  const jan9 = BigInt(Math.floor(new Date(2027, 0, 9, 12, 0).getTime() / 1000))
  it('says nothing is armed without guards', () => {
    expect(blockState([])).toEqual({ label: 'Guarded', selling: false, facts: ['Nothing armed'] })
  })
  it('lists the watched wallets and the first end date, as facts', () => {
    expect(blockState([g(STATUS_ARMED, 6, jan9)])).toEqual({ label: 'Guarded', selling: false, facts: ['6 wallets watched', 'ends 9 Jan'] })
    expect(blockState([g(STATUS_ARMED, 2, jan9), g(STATUS_ARMED, 3, jan6)])).toEqual({
      label: 'Guarded',
      selling: false,
      facts: ['2 guards', '5 wallets watched', 'ends 6 Jan'],
    })
  })
  it('turns to selling when a guard tripped', () => {
    expect(blockState([g(STATUS_ARMED, 2, jan9), g(STATUS_TRIPPED, 3, jan9)])).toEqual({ label: 'Selling', selling: true, facts: ['A guard is selling'] })
    expect(blockState([g(STATUS_TRIPPED, 2, jan9), g(STATUS_TRIPPED, 3, jan9)])).toEqual({ label: 'Selling', selling: true, facts: ['2 guards are selling'] })
  })
})

describe('headline', () => {
  const coin = (mint: string, amount: bigint, expiresAt = 0n) => ({ mint, amount, expiresAt }) as unknown as Guard
  const sym = (m: string) => (m === 'M1' ? 'PRAC' : 'OTHER')
  const fmt = (v: bigint) => `#${v}`
  it('sums the armed amount on one coin', () => {
    expect(headline([coin('M1', 5n), coin('M1', 7n)], sym as never, fmt)).toEqual({ amount: '#12', unit: 'PRAC' })
    expect(headline([coin('M2', 3n)], sym as never, fmt)).toEqual({ amount: '#3', unit: 'OTHER' })
  })
  it('counts guards across coins, and says zero without any', () => {
    expect(headline([coin('M1', 5n), coin('M2', 7n)], sym as never, fmt)).toEqual({ amount: '2', unit: 'guards' })
    expect(headline([], sym as never, fmt)).toEqual({ amount: '0', unit: 'tokens' })
  })
})

describe('watchedNow', () => {
  it('reads the watched accounts in one call, a closed account as zero', async () => {
    const acct = new Uint8Array(165)
    new DataView(acct.buffer).setBigUint64(64, 42n, true)
    const data = getBase64Decoder().decode(acct)
    let asked: unknown[] = []
    const rpc = { getMultipleAccounts: (...a: unknown[]) => ((asked = a), { send: async () => ({ value: [{ data: [data, 'base64'] }, null] }) }) }
    const g = { watched: [w(CLASS_INSIDER, 1n), w(CLASS_EARLY, 1n)] } as unknown as Guard
    expect(await watchedNow(rpc as never, g)).toEqual([42n, 0n])
    expect(asked).toEqual([[A, A], { encoding: 'base64', commitment: 'confirmed' }])
  })

  it('asks nothing for an empty list', async () => {
    const rpc = { getMultipleAccounts: () => { throw new Error('asked') } }
    expect(await watchedNow(rpc as never, { watched: [] } as unknown as Guard)).toEqual([])
  })
})
