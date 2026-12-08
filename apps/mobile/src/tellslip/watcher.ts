// Notices when a guard sold. The app remembers the guards it last saw; when
// one is gone, its last transactions say why: a `Sold` event from the program
// is a sale, anything else (the owner revoked, it expired) is not. The
// receipt comes from that event and the pool, never from a guess.
import { type Address, type Rpc, type Signature, type SolanaRpcApi, getBase64Encoder } from '@solana/kit'
import { type Guard, amountOut, readPool, reserves, saleFromLogs, tokenAmount } from '@tellslip/sdk'

import { nameOf } from './market'
import { type SavedReceipt, storage } from './storage'

/** What the app keeps of a guard, enough to write its receipt once it is gone. */
export type Seen = { address: Address; owner: Address; mint: Address; pool: Address; amount: string }

const KEY = 'seen-guards'
const b64 = getBase64Encoder()

export const seenGuards = (): Seen[] => JSON.parse(storage.getString(KEY) ?? '[]') as Seen[]

/** Guards of `owner` seen before and gone now. */
export function goneSince(owner: Address, now: { address: Address; guard: Guard }[]): Seen[] {
  const live = new Set(now.map((g) => g.address))
  return seenGuards().filter((s) => s.owner === owner && !live.has(s.address))
}

/**
 * Keeps the guards `owner` has now, plus `pending` ones whose sale could not
 * be read yet. Another owner's guards (a wallet switch) stay as they were.
 */
export function remember(owner: Address, now: { address: Address; guard: Guard }[], pending: Seen[] = []): void {
  const kept = seenGuards().filter((s) => s.owner !== owner)
  const mine: Seen[] = now.map((g) => ({ address: g.address, owner, mint: g.guard.mint, pool: g.guard.pool, amount: g.guard.amount.toString() }))
  storage.set(KEY, JSON.stringify([...kept, ...mine, ...pending]))
}

type Tx = { blockTime: bigint | null; meta: { logMessages: readonly string[] | null } | null } | null

/** The guard's sale among its last transactions, with its signature; null if it did not sell. */
export async function saleOf(rpc: Rpc<SolanaRpcApi>, guard: Address) {
  const sigs = await rpc.getSignaturesForAddress(guard, { limit: 5, commitment: 'confirmed' }).send()
  for (const s of sigs) {
    if (s.err) continue
    const tx = (await rpc
      .getTransaction(s.signature as Signature, { encoding: 'json', maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
      .send()) as unknown as Tx
    if (!tx) continue
    const sold = saleFromLogs(tx.meta?.logMessages)
    if (sold) return { ...sold, signature: s.signature as string, blockTime: tx.blockTime ?? s.blockTime ?? null }
  }
  return null
}

/** About how long a slot lasts. */
export const SLOT_MS = 400

/**
 * The receipt for a sale: what it paid, what the same amount would sell for
 * in the pool now, and the time from the trigger to the sale.
 */
export async function receiptFor(rpc: Rpc<SolanaRpcApi>, sale: NonNullable<Awaited<ReturnType<typeof saleOf>>>): Promise<SavedReceipt> {
  const read = async (a: Address) => {
    const { value } = await rpc.getAccountInfo(a, { encoding: 'base64', commitment: 'confirmed' }).send()
    return value ? new Uint8Array(b64.encode(value.data[0])) : null
  }
  let ifHeld = 0n
  const poolData = await read(sale.pool)
  if (poolData) {
    const pool = readPool(poolData)
    const quoteIsA = pool.a.mint !== sale.mint
    const [bv, qv] = quoteIsA ? [pool.b.vault, pool.a.vault] : [pool.a.vault, pool.b.vault]
    const [b, q] = await Promise.all([read(bv), read(qv)])
    const r = reserves(pool, quoteIsA, b ? tokenAmount(b) : 0n, q ? tokenAmount(q) : 0n)
    ifHeld = amountOut(r.base, r.quote, sale.amount)
  }
  const slots = sale.slot > sale.trippedSlot ? sale.slot - sale.trippedSlot : 0n
  return {
    at: sale.blockTime === null ? Date.now() : Number(sale.blockTime) * 1000,
    amount: sale.amount.toString(),
    proceeds: sale.proceeds.toString(),
    ifHeld: ifHeld.toString(),
    sale: sale.signature,
    seconds: String(Math.round((Number(slots) * SLOT_MS) / 1000)),
    cluster: 'devnet',
    symbol: nameOf(sale.mint) ?? undefined,
  }
}

/**
 * Every sale among the guards gone since the last look, as receipts. A guard
 * whose history could not be read is looked at again next time.
 */
export async function newSales(rpc: Rpc<SolanaRpcApi>, owner: Address, now: { address: Address; guard: Guard }[]): Promise<SavedReceipt[]> {
  const out: SavedReceipt[] = []
  const pending: Seen[] = []
  for (const g of goneSince(owner, now)) {
    try {
      const sale = await saleOf(rpc, g.address)
      if (sale && sale.owner === owner) out.push(await receiptFor(rpc, sale))
    } catch {
      pending.push(g)
    }
  }
  remember(owner, now, pending)
  return out
}
