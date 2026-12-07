/** The trust sentence, word for word (docs/design.md, Copy). */
export const TRUST = 'Can sell only what you armed, only after the wallets you watch start dumping, paying only you.'

/** Base units to a decimal string with grouping, at most `max` decimals. */
export function units(v: bigint, decimals: number, max = 4): string {
  const neg = v < 0n
  const a = neg ? -v : v
  const s = a.toString().padStart(decimals + 1, '0')
  const whole = s.slice(0, s.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const frac = s.slice(s.length - decimals, s.length - decimals + max).replace(/0+$/, '')
  const out = `${whole}${frac ? `.${frac}` : ''}`
  return neg && /[1-9]/.test(out) ? `-${out}` : out
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

/** The sheet's one-shot row: how far one sale by every insider would move the price, from bps of it left. */
export function oneShotFact(leftBps: bigint): string {
  const fall = Math.round(Number(10_000n - leftBps) / 100)
  return `If the insiders sold all they hold at once, the price would fall ${fall}%. The program arms only up to 50%.`
}

/** Solana Explorer links, with the cluster named. */
export const explorerTx = (sig: string, cluster: 'devnet' | 'mainnet') => `https://explorer.solana.com/tx/${sig}${cluster === 'devnet' ? '?cluster=devnet' : ''}`
export const explorerAddress = (a: string, cluster: 'devnet' | 'mainnet') => `https://explorer.solana.com/address/${a}${cluster === 'devnet' ? '?cluster=devnet' : ''}`

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A local date and time for lists: "7 Dec, 18:05". */
export function when(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A local day and month: "6 Jan". */
export function dayMonth(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** A signed percentage from bps: "-25%", "+3.5%", "0%". */
export function pctChange(bps: bigint): string {
  const v = Number(bps) / 100
  return `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)}%`
}
