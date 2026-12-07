// Tokens from docs/design.md. Named after state, never primary or accent.
export const color = {
  bg: '#2A1F15',
  surface: '#352819',
  raised: '#41321F',
  line: '#4A3826',
  brand: '#FFB38A',
  inkOnBrand: '#2B1D10',
  armed: '#FFB020',
  safe: '#2FD4A3',
  tripped: '#FF5C4D',
  text: '#F3EDE2',
  text2: '#F2DDB4',
  muted: '#B8A68C',
} as const

export const font = {
  head: 'Archivo_700Bold',
  amount: 'Archivo_600SemiBold',
  body: 'AtkinsonHyperlegibleNext_400Regular',
  bodyBold: 'AtkinsonHyperlegibleNext_700Bold',
  mono: 'AtkinsonHyperlegibleMono_400Regular',
} as const

export const space = { xs: 4, s: 8, m: 16, l: 24, xl: 32 } as const

export const radius = { s: 10, m: 14, l: 18 } as const
