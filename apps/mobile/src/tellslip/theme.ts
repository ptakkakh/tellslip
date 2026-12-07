// Tokens from docs/design.md. Named after state, never primary or accent.
export const color = {
  bg: '#0B0D10',
  surface: '#14171C',
  raised: '#1C2128',
  line: '#262C35',
  brand: '#FF8A4C',
  /** A pressed main button. */
  brandDeep: '#E8733A',
  inkOnBrand: '#1A0D05',
  armed: '#FFC53D',
  safe: '#2EE6A8',
  tripped: '#FF4D5E',
  text: '#F2F4F7',
  text2: '#A6AEBB',
  muted: '#6B7480',
} as const

export const font = {
  head: 'Inter_700Bold',
  amount: 'Inter_700Bold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodyBold: 'Inter_600SemiBold',
  /** Addresses and hashes: Inter's medium, shortened; no second face. */
  mono: 'Inter_500Medium',
} as const

export const space = { xs: 4, s: 8, m: 16, l: 24, xl: 32 } as const

export const radius = { s: 8, m: 10, l: 14, sheet: 22 } as const
