import { afterEach, describe, expect, it, vi } from 'vitest'

import { installId, storage } from '../src/tellslip/storage'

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
