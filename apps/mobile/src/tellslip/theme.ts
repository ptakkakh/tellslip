// Tokens from docs/design.md. Named after state, never primary or accent.
// Espresso ground: the screen is darker than its tiles, so layers part.
export const color = {
  bg: '#1B130C',
  surface: '#2A1F15',
  raised: '#35281C',
  line: '#352D26',
  /** Apricot: the mark's tile and the one main button. Never a state. */
  brand: '#FFB38A',
  /** A pressed main button. */
  brandDeep: '#F29C6E',
  inkOnBrand: '#2B1D10',
  armed: '#FFB020',
  safe: '#2FD4A3',
  tripped: '#FF5C4D',
  text: '#FBF7F0',
  text2: '#E3D3B5',
  muted: '#A8936F',
  /** The slip: the one thing in the app made to look like paper. */
  paper: '#F3EDE2',
  ink: '#2B1D10',
  ink2: '#6A5844',
  /** The stamp on a slip, readable on paper. */
  stamp: '#0E7A5C',
} as const

export const font = {
  /** Archivo Expanded 780: headings and amounts. */
  head: 'Archivo_Expanded780',
  amount: 'Archivo_Expanded780',
  /** Atkinson Hyperlegible Next: everything you read. */
  body: 'AtkinsonNext_400',
  bodyMedium: 'AtkinsonNext_500',
  bodyBold: 'AtkinsonNext_600',
  bodyHeavy: 'AtkinsonNext_700',
  /** Atkinson Hyperlegible Mono: addresses and hashes only. */
  mono: 'AtkinsonMono_500',
} as const

export const space = { xs: 4, s: 8, m: 16, l: 24, xl: 32 } as const

export const radius = { s: 8, m: 14, l: 20, sheet: 26 } as const

/** Motion from docs/design.md: quick for a press, base for a state, bar for a fill, print for a slip. */
export const motion = { quick: 120, base: 220, bar: 420, print: 1700 } as const
