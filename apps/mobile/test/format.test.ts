import { describe, expect, it } from 'vitest'

import { TRUST, dayMonth, explorerAddress, explorerTx, oneShotFact, pctChange, short, units, when } from '../src/tellslip/format'
import { color } from '../src/tellslip/theme'

describe('oneShotFact', () => {
  it('turns the share of price left into the fall, in whole percent', () => {
    expect(oneShotFact(8_264n)).toBe('If the insiders sold all they hold at once, the price would fall 17%. The program arms only up to 50%.')
    expect(oneShotFact(10_000n)).toMatch(/fall 0%/)
    expect(oneShotFact(4_950n)).toMatch(/fall 51%/)
    expect(oneShotFact(4_949n)).toMatch(/fall 51%/)
  })
})

describe('units', () => {
  it('prints base units as a grouped decimal, trimming zeros', () => {
    expect(units(0n, 9)).toBe('0')
    expect(units(1_500_000_000n, 9)).toBe('1.5')
    expect(units(1_234_567_000_000_000n, 9)).toBe('1,234,567')
    expect(units(123_456_789n, 9)).toBe('0.1234')
    expect(units(123_456_789n, 9, 2)).toBe('0.12')
    expect(units(1_000n, 3, 0)).toBe('1')
    expect(units(1_234n, 0)).toBe('1,234')
    expect(units(100n, 0)).toBe('100')
    expect(units(5n, 2)).toBe('0.05')
  })

  it('keeps the sign only when something non-zero is shown', () => {
    expect(units(-1_500_000_000n, 9)).toBe('-1.5')
    expect(units(-1n, 9)).toBe('0')
    expect(units(-1_000n, 3)).toBe('-1')
  })
})

describe('short', () => {
  it('keeps four characters at each end', () => {
    expect(short('ABCDEFGHIJKL')).toBe('ABCD…IJKL')
  })
})

describe('theme', () => {
  it('names colours after state, with the palette from docs/design.md', () => {
    expect(color).toMatchObject({ bg: '#1B130C', surface: '#2A1F15', brand: '#FFB38A', armed: '#FFB020', safe: '#2FD4A3', tripped: '#FF5C4D', paper: '#F3EDE2' })
  })
})

describe('explorer links', () => {
  it('names devnet and leaves mainnet bare', () => {
    expect(explorerTx('abc', 'devnet')).toBe('https://explorer.solana.com/tx/abc?cluster=devnet')
    expect(explorerTx('abc', 'mainnet')).toBe('https://explorer.solana.com/tx/abc')
    expect(explorerAddress('xyz', 'devnet')).toBe('https://explorer.solana.com/address/xyz?cluster=devnet')
    expect(explorerAddress('xyz', 'mainnet')).toBe('https://explorer.solana.com/address/xyz')
  })
})

describe('when', () => {
  it('writes the local day, month and time with leading zeros', () => {
    expect(when(new Date(2026, 11, 7, 8, 5).getTime())).toBe('7 Dec, 08:05')
    expect(dayMonth(new Date(2027, 0, 6, 23, 59).getTime())).toBe('6 Jan')
    expect(dayMonth(new Date(2026, 11, 31, 0, 1).getTime())).toBe('31 Dec')
    expect(when(new Date(2026, 0, 31, 23, 59).getTime())).toBe('31 Jan, 23:59')
    const names = Array.from({ length: 12 }, (_, m) => when(new Date(2026, m, 1, 12, 0).getTime()).split(' ')[1])
    expect(names).toEqual(['Jan,', 'Feb,', 'Mar,', 'Apr,', 'May,', 'Jun,', 'Jul,', 'Aug,', 'Sep,', 'Oct,', 'Nov,', 'Dec,'])
  })
})

describe('pctChange', () => {
  it('signs the change and keeps one decimal only when needed', () => {
    expect(pctChange(-2500n)).toBe('-25%')
    expect(pctChange(350n)).toBe('+3.5%')
    expect(pctChange(0n)).toBe('0%')
    expect(pctChange(-1234n)).toBe('-12.3%')
  })
})

describe('TRUST', () => {
  it('is the trust sentence word for word', () => {
    expect(TRUST).toBe('Can sell only what you armed, only after the wallets you watch start dumping, paying only you.')
  })
})
