// The devnet market and the guard sheet. Coins trade in real Raydium CPMM
// pools on devnet; the faucet gives practice quote to buy them with. The
// sheet for any token comes from the keeper (pool, gates, the wallets to
// watch from chain history), and arming signs exactly what it lists.
import { type Address, getBase64Encoder } from '@solana/kit'
import {
  RAYDIUM_CPMM,
  amountOut,
  armInstruction,
  ata,
  cpmmSwapInstruction,
  createAtaIdempotentInstruction,
  getWatchDecoder,
  readPool,
  reserves,
  tokenAmount,
} from '@tellslip/sdk'

import type { Owner } from './owner'
import { rpcFor } from './rpc'
import { storage } from './storage'
import { worker } from './worker'

export type MarketCoin = { symbol: string; mint: Address; pool: Address; quoteMint: Address; base: string; quote: string }

export type SheetWallet = { account: Address; owner: Address; class: number; source: string; balance: string; firstBuySecs?: number }

export type Sheet = {
  cluster: string
  mint: Address
  pool: Address
  dexProgram: Address
  watch: Address
  lpMint: Address
  quoteMint: Address
  tokenProgram: Address
  quoteTokenProgram: Address
  ownerTokenAccount: Address
  ownerQuoteAccount: Address
  maxAmount: string
  reserves: { base: string; quote: string }
  createdAt: number
  watched: SheetWallet[]
}

export type Refusal = { refused: string }

const b64 = getBase64Encoder()
const rpc = () => rpcFor('devnet')

async function account(a: Address): Promise<Uint8Array | null> {
  const { value } = await rpc().getAccountInfo(a, { encoding: 'base64', commitment: 'confirmed' }).send()
  return value ? new Uint8Array(b64.encode(value.data[0])) : null
}

const names = (): Record<string, string> => JSON.parse(storage.getString('coin-names') ?? '{}') as Record<string, string>
const quotes = (): string[] => JSON.parse(storage.getString('quote-mints') ?? '[]') as string[]

/** A market coin's symbol, once the market has been listed on this phone. */
export const nameOf = (mint: string): string | null => names()[mint] ?? null

/** The practice quote: what the faucet gives and the market prices in. */
export const isQuote = (mint: string): boolean => quotes().includes(mint) || (JSON.parse(storage.getString('practice-quotes') ?? '[]') as string[]).includes(mint)

function remember(coins: MarketCoin[]) {
  storage.set('coin-names', JSON.stringify({ ...names(), ...Object.fromEntries(coins.map((c) => [c.mint, c.symbol])) }))
  const q = new Set([...quotes(), ...coins.map((c) => c.quoteMint)])
  storage.set('quote-mints', JSON.stringify([...q]))
}

export async function marketCoins(): Promise<MarketCoin[]> {
  const { coins } = await worker<{ coins: MarketCoin[] }>('/v1/market/coins')
  remember(coins)
  return coins
}

/** Quote per whole token, both sides at their decimals (6 and 9). */
export const price = (c: Pick<MarketCoin, 'base' | 'quote'>): number => (Number(c.base) === 0 ? 0 : (Number(c.quote) / 1e9) / (Number(c.base) / 1e6))

export async function faucet(owner: Address): Promise<{ quoteMint: Address; amount: string; signature: string }> {
  const out = await worker<{ quoteMint: Address; amount: string; signature: string }>('/v1/market/faucet', { body: { owner } })
  const q = new Set([...quotes(), out.quoteMint])
  storage.set('quote-mints', JSON.stringify([...q]))
  return out
}

/** Accepted below the quoted amount: 2%. */
export const SLIPPAGE_BPS = 200n

/** Buys `coin` with `quoteIn` of its quote from the owner's account, in the pool, signed by the owner. */
export async function buy(owner: Owner, coin: Pick<MarketCoin, 'mint' | 'pool' | 'quoteMint'>, quoteIn: bigint): Promise<{ signature: string; expected: bigint }> {
  const data = await account(coin.pool)
  if (!data) throw new Error('The pool is not there')
  const pool = readPool(data)
  const quoteIsA = pool.a.mint === coin.quoteMint
  const [baseVault, quoteVault] = quoteIsA ? [pool.b.vault, pool.a.vault] : [pool.a.vault, pool.b.vault]
  const [bv, qv] = await Promise.all([account(baseVault), account(quoteVault)])
  const r = reserves(pool, quoteIsA, bv ? tokenAmount(bv) : 0n, qv ? tokenAmount(qv) : 0n)
  // The pool keeps a 0.25% fee from what goes in.
  const expected = amountOut(r.quote, r.base, (quoteIn * 9_975n) / 10_000n)
  const me = owner.signer.address
  const side = quoteIsA ? pool.b : pool.a
  const quoteSide = quoteIsA ? pool.a : pool.b
  const out = await createAtaIdempotentInstruction(me, me, coin.mint, side.tokenProgram!)
  const swap = await cpmmSwapInstruction({
    program: RAYDIUM_CPMM.devnet,
    owner: me,
    poolAddress: coin.pool,
    pool,
    inMint: coin.quoteMint,
    inAccount: await ata(me, coin.quoteMint, quoteSide.tokenProgram!),
    outAccount: out.address,
    amountIn: quoteIn,
    minOut: (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n,
  })
  // The owner pays the fee, so the sender's signature covers the swap's signer too.
  return { signature: await owner.send([out.instruction, swap]), expected }
}

export async function sheetFor(mint: Address, owner: Address): Promise<Sheet | Refusal> {
  return worker<Sheet | Refusal>('/v1/sheet', { body: { mint, owner } })
}

/** Arms `amount` with the sheet's watch list, making the quote account the payout needs first. */
export async function arm(owner: Owner, s: Sheet, amount: bigint): Promise<string> {
  const watchData = await account(s.watch)
  if (!watchData) throw new Error('The pool is not ready yet')
  const me = owner.signer.address
  const quote = await createAtaIdempotentInstruction(me, me, s.quoteMint, s.quoteTokenProgram)
  const ix = await armInstruction({
    owner: owner.signer,
    watchAddress: s.watch,
    watch: getWatchDecoder().decode(watchData),
    lpMint: s.lpMint,
    ownerTokenAccount: s.ownerTokenAccount,
    amount,
    watched: s.watched.map((w) => ({ account: w.account, class: w.class })),
    tokenProgram: s.tokenProgram,
    quoteTokenProgram: s.quoteTokenProgram,
  })
  return owner.send([quote.instruction, ix])
}
