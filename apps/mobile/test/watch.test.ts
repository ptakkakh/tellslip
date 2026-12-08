import { type Address, getBase64Decoder } from '@solana/kit'
import { CLASS_EARLY, CLASS_INSIDER, type Guard, STATUS_ARMED, STATUS_TRIPPED } from '@tellslip/sdk'
import { describe, expect, it } from 'vitest'

import { changeBps, daysLeft, firstLookLine, guardBar, headline, holderShares, homeLine, mintSupply, progress, ruleLines, sharePct, watchedNow } from '../src/tellslip/watch'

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

describe('guardBar', () => {
  const g = (status: number, expiresAt: number) => ({ ...guard(status, 2), expiresAt: BigInt(expiresAt) }) as unknown as Guard
  const DAY = 86_400
  const jan9 = Math.floor(new Date(2027, 0, 9, 12, 0).getTime() / 1000)
  it('is nothing without guards', () => {
    expect(guardBar([])).toBeNull()
  })
  it('fills with the share of the 30 days that has passed, and says what is left', () => {
    expect(guardBar([g(STATUS_ARMED, jan9)], jan9 - 26 * DAY - 60)).toEqual({ tone: 'armed', fill: (4 * DAY - 60) / (30 * DAY), left: 'Guarded', right: '26 days left, ends 9 Jan' })
    expect(guardBar([g(STATUS_ARMED, jan9)], jan9 - DAY - 60)?.right).toBe('1 day left, ends 9 Jan')
    expect(guardBar([g(STATUS_ARMED, jan9)], jan9 - 60)?.right).toBe('Less than a day left, ends 9 Jan')
  })
  it('never fills past either end', () => {
    expect(guardBar([g(STATUS_ARMED, jan9)], jan9 + DAY)?.fill).toBe(1)
    expect(guardBar([g(STATUS_ARMED, jan9)], jan9 - 40 * DAY)?.fill).toBe(0)
  })
  it('counts several guards and follows the one that ends first', () => {
    expect(guardBar([g(STATUS_ARMED, jan9), g(STATUS_ARMED, jan9 - 3 * DAY)], jan9 - 10 * DAY)).toMatchObject({ left: '2 guards', right: '7 days left, ends 6 Jan' })
  })
  it('is full and red while one sells, with the floor', () => {
    expect(guardBar([g(STATUS_ARMED, jan9), g(STATUS_TRIPPED, jan9)])).toEqual({ tone: 'tripped', fill: 1, left: 'Selling', right: 'Never below 94%' })
  })
  it('counts from now by default', () => {
    const now = Math.floor(Date.now() / 1000)
    expect(guardBar([g(STATUS_ARMED, now + 3 * DAY + 60)])?.right).toMatch(/^3 days left, ends /)
  })
})

describe('homeLine', () => {
  const g = (status: number, n: number) => guard(status, n) as unknown as Guard
  it('is empty without guards', () => {
    expect(homeLine([])).toBe('')
  })
  it('says a sale is under way', () => {
    expect(homeLine([g(STATUS_ARMED, 2), g(STATUS_TRIPPED, 3)])).toBe('The watched wallets are selling. Selling yours now.')
    expect(homeLine([g(STATUS_TRIPPED, 2), g(STATUS_TRIPPED, 3)])).toBe('2 guards are selling yours now.')
  })
  it('counts guards and wallets when there are several', () => {
    expect(homeLine([g(STATUS_ARMED, 2), g(STATUS_ARMED, 3)])).toBe('2 guards, 5 wallets watched.')
  })
  it('counts the wallets until their balances are read', () => {
    expect(homeLine([g(STATUS_ARMED, 3)])).toBe('3 wallets watched.')
  })
  it('names the rule closest to setting it off', () => {
    const ins = progress([w(CLASS_INSIDER, 10000n), w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n)], [9800n, 10000n, 10000n])
    expect(homeLine([g(STATUS_ARMED, 3)], ins)).toBe('Insiders down 2% of the 25% that sets it off.')
    const exits = progress([w(CLASS_INSIDER, 10000n), w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n)], [9900n, 500n, 10000n, 10000n, 10000n])
    expect(homeLine([g(STATUS_ARMED, 5)], exits)).toBe('1 of the 2 early exits that set it off.')
    const fell = progress([w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n), w(CLASS_EARLY, 10000n)], [7000n, 7000n, 7000n, 7000n])
    expect(homeLine([g(STATUS_ARMED, 4)], fell)).toBe('Early buyers down 30% of the 50% that sets it off.')
  })
  it('says nobody has sold when every rule is at zero', () => {
    const p = progress([w(CLASS_INSIDER, 10000n), w(CLASS_EARLY, 10000n)], [10000n, 10000n])
    expect(homeLine([g(STATUS_ARMED, 2)], p)).toBe('2 wallets watched. None has sold.')
    expect(homeLine([g(STATUS_ARMED, 1)], progress([w(CLASS_INSIDER, 10000n)], [10000n]))).toBe('1 wallet watched. None has sold.')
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

describe('holderShares', () => {
  const ws = [
    { class: CLASS_INSIDER, balance: '300' },
    { class: CLASS_INSIDER, balance: '80' },
    { class: CLASS_EARLY, balance: '210' },
  ]
  it('splits the supply into insiders, early buyers, the pool and the rest', () => {
    expect(holderShares(ws, 250n, 1000n)).toEqual({ insiders: 0.38, early: 0.21, pool: 0.25, rest: expect.closeTo(0.16, 6) })
  })
  it('never gives a negative rest and is empty without a supply', () => {
    expect(holderShares(ws, 900n, 1000n).rest).toBe(0)
    expect(holderShares(ws, 1n, 0n)).toEqual({ insiders: 0, early: 0, pool: 0, rest: 0 })
  })
})

describe('sharePct and firstLookLine', () => {
  it('rounds a share and says "under 1%" for a sliver', () => {
    expect(sharePct(0.384)).toBe('38%')
    expect(sharePct(0.004)).toBe('under 1%')
    expect(sharePct(0)).toBe('0%')
  })
  it('names the insiders first, then the early buyers, then nobody', () => {
    expect(firstLookLine({ insiders: 0.38, early: 0.2, pool: 0.3, rest: 0.12 })).toBe('Insiders hold 38% of the supply. The guard sells once they sell 25% of it.')
    expect(firstLookLine({ insiders: 0, early: 0.2, pool: 0.3, rest: 0.5 })).toBe('Early buyers hold 20% of the supply. The guard sells once 2 of them leave.')
    expect(firstLookLine({ insiders: 0, early: 0, pool: 0.3, rest: 0.7 })).toBe('None of the watched wallets holds any of it now.')
  })
})

describe('mintSupply', () => {
  it('reads the u64 at byte 36 and is zero for short data', () => {
    const d = new Uint8Array(82)
    new DataView(d.buffer).setBigUint64(36, 1_000_000_000_000_000n, true)
    expect(mintSupply(d)).toBe(1_000_000_000_000_000n)
    expect(mintSupply(d.subarray(0, 43))).toBe(0n)
  })
})
