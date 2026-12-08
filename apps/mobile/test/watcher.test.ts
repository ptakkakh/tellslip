// Noticing a sale: guards remembered between looks, the Sold event read from
// a gone guard's transactions, and the receipt built from it and the pool.
import { type Address, generateKeyPairSigner, getBase64Decoder } from '@solana/kit'
import { type Guard, TOKEN_PROGRAM, amountOut, getClosedEventEncoder, getSoldEventEncoder } from '@tellslip/sdk'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ readPool: vi.fn() }))
vi.mock('@tellslip/sdk', async (orig) => ({ ...(await orig<typeof import('@tellslip/sdk')>()), readPool: mocks.readPool }))

import { storage } from '../src/tellslip/storage'
import { SLOT_MS, goneSince, newSales, receiptFor, remember, saleOf, seenGuards } from '../src/tellslip/watcher'

const addr = async () => (await generateKeyPairSigner()).address
const b64 = getBase64Decoder()
const token = (amount: bigint) => {
  const d = new Uint8Array(165)
  new DataView(d.buffer).setBigUint64(64, amount, true)
  return d
}

let ME: Address, OTHER: Address, MINT: Address, POOL: Address, BV: Address, QV: Address, G1: Address, G2: Address
let accounts: Map<string, Uint8Array>
let sigs: Map<string, { signature: string; err: unknown; blockTime: bigint | null }[]>
let txs: Map<string, unknown>
let rpc: never
let calls: { method: string; config: unknown }[]

beforeAll(async () => {
  ;[ME, OTHER, MINT, POOL, BV, QV, G1, G2] = await Promise.all(Array.from({ length: 8 }, addr))
})
beforeEach(() => {
  storage.clearAll()
  accounts = new Map()
  sigs = new Map()
  txs = new Map()
  mocks.readPool.mockReset()
  calls = []
  const log = (method: string, config: unknown) => calls.push({ method, config })
  rpc = {
    getSignaturesForAddress: (a: string, c: unknown) => (log('sigs', c), { send: async () => sigs.get(a) ?? [] }),
    getTransaction: (s: string, c: unknown) => (log('tx', c), { send: async () => txs.get(s) ?? null }),
    getAccountInfo: (a: string, c: unknown) => ({
      send: async () => {
        log('account', c)
        const d = accounts.get(a)
        return { value: d ? { data: [b64.decode(d), 'base64'] } : null }
      },
    }),
  } as never
})

const guard = (address: Address, amount = 10n) => ({ address, guard: { mint: MINT, pool: POOL, amount } as unknown as Guard })
const sold = (o: Partial<{ owner: Address; amount: bigint; proceeds: bigint; trippedSlot: bigint; slot: bigint }> = {}) =>
  `Program data: ${b64.decode(
    getSoldEventEncoder().encode({ owner: ME, mint: MINT, pool: POOL, amount: 1_000n, proceeds: 70n, floor: 60n, trippedSlot: 100n, slot: 125n, seller: OTHER, ...o }),
  )}`

describe('seen guards', () => {
  it('remembers this owner\'s guards and leaves another owner\'s alone', () => {
    remember(OTHER, [guard(G2)])
    remember(ME, [guard(G1, 5n)])
    expect(seenGuards()).toEqual([
      { address: G2, owner: OTHER, mint: MINT, pool: POOL, amount: '10' },
      { address: G1, owner: ME, mint: MINT, pool: POOL, amount: '5' },
    ])
    expect(goneSince(ME, [guard(G1)])).toEqual([])
    expect(goneSince(ME, []).map((s) => s.address)).toEqual([G1])
    expect(goneSince(OTHER, [guard(G2)])).toEqual([])
    expect(JSON.parse(storage.getString('seen-guards')!)).toHaveLength(2)
  })
})

describe('saleOf', () => {
  it('finds the Sold event, skipping failed and other transactions', async () => {
    sigs.set(G1, [
      { signature: 'failed', err: { e: 1 }, blockTime: 1n },
      { signature: 'closed', err: null, blockTime: 2n },
      { signature: 'gone', err: null, blockTime: 2n },
      { signature: 'sale', err: null, blockTime: 3n },
    ])
    txs.set('failed', { blockTime: 1n, meta: { logMessages: [sold({ proceeds: 1n })] } })
    txs.set('closed', { blockTime: 2n, meta: { logMessages: [`Program data: ${b64.decode(getClosedEventEncoder().encode({ owner: ME, mint: MINT, reason: 0 }))}`] } })
    txs.set('sale', { blockTime: null, meta: { logMessages: [sold()] } })
    const s = await saleOf(rpc, G1)
    expect(s).toMatchObject({ signature: 'sale', blockTime: 3n, proceeds: 70n, owner: ME })
    expect(calls).toContainEqual({ method: 'sigs', config: { limit: 5, commitment: 'confirmed' } })
    expect(calls).toContainEqual({ method: 'tx', config: { encoding: 'json', maxSupportedTransactionVersion: 0, commitment: 'confirmed' } })
    txs.set('sale', { blockTime: 9n, meta: { logMessages: [sold()] } })
    expect((await saleOf(rpc, G1))?.blockTime).toBe(9n)
  })

  it('is null for a guard that was revoked', async () => {
    sigs.set(G1, [{ signature: 'closed', err: null, blockTime: null }])
    txs.set('closed', { blockTime: null, meta: null })
    expect(await saleOf(rpc, G1)).toBeNull()
    sigs.set(G1, [{ signature: 'sale', err: null, blockTime: null }])
    txs.set('sale', { blockTime: null, meta: { logMessages: [sold()] } })
    expect((await saleOf(rpc, G1))?.blockTime).toBeNull()
  })
})

describe('receiptFor', () => {
  it('reads what holding would sell for now and the time from the trigger', async () => {
    storage.set('coin-names', JSON.stringify({ [MINT]: 'FERN' }))
    accounts.set(POOL, new Uint8Array([1]))
    accounts.set(BV, token(1_000_000n))
    accounts.set(QV, token(5_000_000_000n))
    for (const quoteIsA of [false, true]) {
      const base = { mint: MINT, vault: BV, tokenProgram: TOKEN_PROGRAM, adjust: 0n }
      const quote = { mint: OTHER, vault: QV, tokenProgram: TOKEN_PROGRAM, adjust: 0n }
      mocks.readPool.mockReturnValue(quoteIsA ? { a: quote, b: base } : { a: base, b: quote })
      const sale = { owner: ME, mint: MINT, pool: POOL, amount: 1_000n, proceeds: 70n, floor: 60n, trippedSlot: 100n, slot: 125n, seller: OTHER, signature: 'sale', blockTime: 1_700n }
      expect(await receiptFor(rpc, sale)).toEqual({
        at: 1_700_000,
        amount: '1000',
        proceeds: '70',
        ifHeld: amountOut(1_000_000n, 5_000_000_000n, 1_000n).toString(),
        sale: 'sale',
        seconds: String(Math.round((25 * SLOT_MS) / 1000)),
        cluster: 'devnet',
        symbol: 'FERN',
      })
    }
    expect(amountOut(1_000_000n, 5_000_000_000n, 1_000n)).toBeGreaterThan(0n)
    expect(calls.filter((c) => c.method === 'account').every((c) => JSON.stringify(c.config) === JSON.stringify({ encoding: 'base64', commitment: 'confirmed' }))).toBe(true)
  })

  it('without a pool, holding reads as nothing, and the time never goes below zero', async () => {
    const r = await receiptFor(rpc, { owner: ME, mint: MINT, pool: POOL, amount: 1n, proceeds: 1n, floor: 1n, trippedSlot: 9n, slot: 5n, seller: OTHER, signature: 's', blockTime: null })
    expect(r).toMatchObject({ ifHeld: '0', seconds: '0', symbol: undefined })
    expect(Math.abs(r.at - Date.now())).toBeLessThan(5_000)
    mocks.readPool.mockReturnValue({ a: { mint: MINT, vault: BV, adjust: 0n }, b: { mint: OTHER, vault: QV, adjust: 0n } })
    accounts.set(POOL, new Uint8Array([1]))
    expect((await receiptFor(rpc, { owner: ME, mint: MINT, pool: POOL, amount: 1n, proceeds: 1n, floor: 1n, trippedSlot: 1n, slot: 1n, seller: OTHER, signature: 's', blockTime: 1n })).ifHeld).toBe('0')
  })
})

describe('newSales', () => {
  it('turns each gone guard that sold into a receipt, once', async () => {
    remember(ME, [guard(G1), guard(G2)])
    sigs.set(G1, [{ signature: 'sale', err: null, blockTime: 5n }])
    txs.set('sale', { blockTime: 5n, meta: { logMessages: [sold()] } })
    sigs.set(G2, [{ signature: 'revoked', err: null, blockTime: 5n }])
    txs.set('revoked', { blockTime: 5n, meta: { logMessages: ['Program log: Instruction: RevokeAll'] } })
    const out = await newSales(rpc, ME, [])
    expect(out.map((r) => r.sale)).toEqual(['sale'])
    expect(await newSales(rpc, ME, [])).toEqual([])
  })

  it('ignores a sale paid to someone else', async () => {
    remember(ME, [guard(G1)])
    sigs.set(G1, [{ signature: 'sale', err: null, blockTime: 5n }])
    txs.set('sale', { blockTime: 5n, meta: { logMessages: [sold({ owner: OTHER })] } })
    expect(await newSales(rpc, ME, [])).toEqual([])
  })

  it('looks again next time when the history could not be read', async () => {
    remember(ME, [guard(G1)])
    const flaky = rpc as unknown as { getSignaturesForAddress: unknown }
    const ok = flaky.getSignaturesForAddress
    flaky.getSignaturesForAddress = () => ({ send: async () => Promise.reject(new Error('429')) })
    expect(await newSales(rpc, ME, [])).toEqual([])
    expect(seenGuards().map((s) => s.address)).toEqual([G1])
    flaky.getSignaturesForAddress = ok
    sigs.set(G1, [{ signature: 'sale', err: null, blockTime: 5n }])
    txs.set('sale', { blockTime: 5n, meta: { logMessages: [sold()] } })
    expect((await newSales(rpc, ME, [])).map((r) => r.sale)).toEqual(['sale'])
    expect(seenGuards()).toEqual([])
  })
})
