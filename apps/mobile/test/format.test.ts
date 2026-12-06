import { describe, expect, it } from 'vitest'

import { short, units } from '../src/tellslip/format'
import { color } from '../src/tellslip/theme'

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
    expect(color).toMatchObject({ bg: '#2A1F15', brand: '#FFB38A', armed: '#FFB020', safe: '#2FD4A3', tripped: '#FF5C4D' })
  })
})
