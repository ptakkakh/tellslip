import { afterEach, describe, expect, it, vi } from 'vitest'

import { installId, receipts, saveReceipt, setWelcomed, storage, welcomed } from '../src/tellslip/storage'

const filled = (byte: number) => vi.spyOn(crypto, 'getRandomValues').mockImplementation(((b: Uint8Array) => b.fill(byte)) as typeof crypto.getRandomValues)

afterEach(() => {
  vi.restoreAllMocks()
  storage.clearAll()
})

describe('installId', () => {
  it('makes a version 4 UUID once and keeps it', () => {
    const id = installId()
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(installId()).toBe(id)
    expect(storage.getString('install-id')).toBe(id)
  })

  it('sets the version and variant bits whatever the random bytes', () => {
    filled(0xff)
    expect(installId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
    storage.clearAll()
    filled(0)
    expect(installId()).toBe('00000000-0000-4000-8000-000000000000')
  })

  it('returns a stored id as it is', () => {
    storage.set('install-id', 'kept')
    expect(installId()).toBe('kept')
  })
})

describe('receipts', () => {
  const r = (sale: string, at = 1) => ({ at, amount: '1', proceeds: '2', ifHeld: '1', sale, seconds: '3', cluster: 'devnet' })

  it('starts empty and keeps the newest first', () => {
    expect(receipts()).toEqual([])
    saveReceipt(r('a', 1))
    saveReceipt(r('b', 2))
    expect(receipts().map((x) => x.sale)).toEqual(['b', 'a'])
  })

  it('keeps one entry per sale', () => {
    saveReceipt(r('a', 1))
    saveReceipt(r('a', 2))
    expect(receipts()).toEqual([r('a', 2)])
  })

  it('keeps receipts without a sale signature apart', () => {
    saveReceipt(r('', 1))
    saveReceipt(r('', 2))
    expect(receipts()).toHaveLength(2)
  })

  it('keeps the last 50', () => {
    for (let i = 0; i < 52; i++) saveReceipt(r(`s${i}`, i))
    expect(receipts()).toHaveLength(50)
    expect(receipts()[0].sale).toBe('s51')
    expect(receipts()[49].sale).toBe('s2')
  })
})

describe('welcome', () => {
  it('shows until it is marked seen', () => {
    expect(welcomed()).toBe(false)
    setWelcomed()
    expect(welcomed()).toBe(true)
  })
})
