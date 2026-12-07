// Practice on devnet, with the connected wallet or, without one, a session key
// kept on this phone: no real money either way. The Worker lends a practice
// coin; after arming, the coin's insiders dump on request and the keeper sells
// the guard.
import {
  type Address,
  type Instruction,
  type KeyPairSigner,
  type TransactionSigner,
  address,
  createKeyPairSignerFromPrivateKeyBytes,
  createNoopSigner,
  getBase64Encoder,
} from '@solana/kit'
import {
  STATUS_TRIPPED,
  TOKEN_PROGRAM,
  amountOut,
  armInstruction,
  findGuardPda,
  getGuardDecoder,
  getWatchDecoder,
  readPool,
  reserves,
  tokenAmount,
} from '@tellslip/sdk'

import { rpcFor } from './rpc'
import { type SignTransactions, sendLocal, sendWithWallet } from './send'
import { storage } from './storage'
import { worker } from './worker'

export type Lease = {
  mint: Address
  quoteMint: Address
  pool: Address
  watch: Address
  lpMint: Address
  ownerTokenAccount: Address
  ownerQuoteAccount: Address
  amount: string
  watched: { account: Address; class: number }[]
}

export type Receipt = {
  mint: Address
  amount: bigint
  proceeds: bigint
  ifHeld: bigint
  saleSignature: string | null
  /** Seconds from the insiders' last sale to ours, from block times. */
  seconds: number | null
  cluster: 'devnet'
}

const b64 = getBase64Encoder()
const rpc = () => rpcFor('devnet')

export async function sessionKey(): Promise<KeyPairSigner> {
  let seed = storage.getString('practice-seed')
  if (!seed) {
    const b = new Uint8Array(32)
    crypto.getRandomValues(b)
    seed = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
    storage.set('practice-seed', seed)
  }
  const bytes = Uint8Array.from(seed.match(/../g)!.map((h) => parseInt(h, 16)))
  return createKeyPairSignerFromPrivateKeyBytes(bytes)
}

async function account(a: Address): Promise<Uint8Array | null> {
  const { value } = await rpc().getAccountInfo(a, { encoding: 'base64', commitment: 'confirmed' }).send()
  return value ? new Uint8Array(b64.encode(value.data[0])) : null
}

export async function lease(owner: Address): Promise<Lease> {
  const l = await worker<Lease>('/v1/practice/lease', { body: { owner } })
  const known = practiceMints()
  if (!known.includes(l.mint)) storage.set('practice-mints', JSON.stringify([...known, l.mint]))
  return l
}

/** Practice coins this phone has been lent, so the bags list can tell them apart. */
export function practiceMints(): string[] {
  return JSON.parse(storage.getString('practice-mints') ?? '[]') as string[]
}

/** Sends the instructions signed by the owner: the session key or the wallet. */
export type Send = (ixs: Instruction[]) => Promise<string>

export async function arm(owner: TransactionSigner, l: Lease, send: Send): Promise<string> {
  const watchData = await account(l.watch)
  if (!watchData) throw new Error('The practice pool is not ready')
  const ix = await armInstruction({
    owner,
    watchAddress: l.watch,
    watch: getWatchDecoder().decode(watchData),
    lpMint: l.lpMint,
    ownerTokenAccount: l.ownerTokenAccount,
    amount: BigInt(l.amount),
    watched: l.watched,
    tokenProgram: TOKEN_PROGRAM,
    quoteTokenProgram: TOKEN_PROGRAM,
  })
  return send([ix])
}

/** The session key's sender. */
export const sendAs = (owner: KeyPairSigner): Send => (ixs) => sendLocal(rpc(), owner, ixs)

export type Owner = { signer: TransactionSigner; send: Send; wallet: boolean }

/** The connected wallet signs when there is one; otherwise the session key. */
export async function ownerOf(wallet?: { address: Address; sign: SignTransactions }): Promise<Owner> {
  if (wallet) {
    const signer = createNoopSigner(wallet.address)
    return { signer, send: (ixs) => sendWithWallet(rpc(), signer, ixs, wallet.sign), wallet: true }
  }
  const key = await sessionKey()
  return { signer: key, send: sendAs(key), wallet: false }
}

export async function dump(stage: 'start' | 'rest' = 'start'): Promise<string[]> {
  const out = await worker<{ signatures: string[] }>('/v1/practice/dump', { method: 'POST', body: { stage } })
  return out.signatures
}

export type Phase = 'armed' | 'tripped' | 'sold'

/**
 * Between reads of the guard. The keeper checks every 3 seconds, and the
 * Worker allows 120 RPC calls a minute per install, arming included.
 */
export const POLL_MS = 2_000

/** Follows the guard until it is sold, reporting each phase. */
export async function follow(owner: Address, l: Lease, dumpSigs: string[], onPhase: (p: Phase) => void, timeoutMs = 180_000): Promise<Receipt> {
  const [guard] = await findGuardPda({ owner, mint: address(l.mint) })
  const end = Date.now() + timeoutMs
  let last: Phase = 'armed'
  // Proceeds are what the sale added, whatever the account held before.
  const before = await account(l.ownerQuoteAccount).then((d) => (d ? tokenAmount(d) : 0n))
  while (Date.now() < end) {
    const g = await account(guard)
    if (!g) break
    const phase: Phase = getGuardDecoder().decode(g).status === STATUS_TRIPPED ? 'tripped' : 'armed'
    if (phase !== last) onPhase((last = phase))
    await new Promise((r) => setTimeout(r, POLL_MS))
  }
  if (Date.now() >= end) throw new Error('No sale in time')
  onPhase('sold')
  // The rest of the dump, which the guard got you out ahead of.
  await dump('rest').catch(() => [])

  const amount = BigInt(l.amount)
  const [quoteAcct, poolData] = await Promise.all([account(l.ownerQuoteAccount), account(l.pool)])
  const proceeds = (quoteAcct ? tokenAmount(quoteAcct) : 0n) - before
  let ifHeld = 0n
  if (poolData) {
    const pool = readPool(poolData)
    const quoteIsA = pool.a.mint === l.quoteMint
    const [baseVault, quoteVault] = quoteIsA ? [pool.b.vault, pool.a.vault] : [pool.a.vault, pool.b.vault]
    const [bv, qv] = await Promise.all([account(baseVault), account(quoteVault)])
    const r = reserves(pool, quoteIsA, bv ? tokenAmount(bv) : 0n, qv ? tokenAmount(qv) : 0n)
    ifHeld = amountOut(r.base, r.quote, amount)
  }
  const sigs = await rpc().getSignaturesForAddress(l.ownerQuoteAccount, { limit: 1, commitment: 'confirmed' }).send()
  const sale = sigs[0] ?? null
  let seconds: number | null = null
  if (sale && dumpSigs.length) {
    // A fresh signature may come without its block time; the slot has one.
    const time = (slot: bigint) => rpc().getBlockTime(slot).send().catch(() => null)
    const sold = sale.blockTime ?? (await time(sale.slot))
    const st = await rpc().getSignatureStatuses([dumpSigs[dumpSigs.length - 1] as never], { searchTransactionHistory: true }).send()
    const slot = st.value[0]?.slot
    const t = slot ? await time(slot) : null
    if (sold !== null && t !== null) seconds = Number(sold) - Number(t)
  }
  return { mint: l.mint, amount, proceeds, ifHeld, saleSignature: sale?.signature ?? null, seconds, cluster: 'devnet' }
}
