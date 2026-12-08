// Who signs on devnet: the wallet, or the session key kept on this phone.
import { createKeyPairSignerFromPrivateKeyBytes, generateKeyPairSigner } from '@solana/kit'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  sendLocal: vi.fn(async () => 'localSig'),
  sendWithWallet: vi.fn(async () => 'walletSig'),
  rpc: { devnet: true },
}))
vi.mock('../src/tellslip/send', () => ({ sendLocal: mocks.sendLocal, sendWithWallet: mocks.sendWithWallet }))
vi.mock('../src/tellslip/rpc', () => ({ rpcFor: (c: string) => (expect(c).toBe('devnet'), mocks.rpc) }))

import { ownerOf, sendAs, sessionKey } from '../src/tellslip/owner'
import { storage } from '../src/tellslip/storage'

beforeEach(() => {
  storage.clearAll()
  mocks.sendLocal.mockClear()
  mocks.sendWithWallet.mockClear()
})

describe('sessionKey', () => {
  it('makes a seed once and signs with it every time', async () => {
    const a = await sessionKey()
    const seed = storage.getString('practice-seed')!
    expect(seed).toMatch(/^[0-9a-f]{64}$/)
    expect((await sessionKey()).address).toBe(a.address)
    const bytes = Uint8Array.from(seed.match(/../g)!.map((h) => parseInt(h, 16)))
    expect((await createKeyPairSignerFromPrivateKeyBytes(bytes)).address).toBe(a.address)
  })

  it('reads a stored seed', async () => {
    storage.set('practice-seed', '01'.repeat(32))
    const expected = await createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(32).fill(1))
    expect((await sessionKey()).address).toBe(expected.address)
  })
})

describe('ownerOf', () => {
  it('signs with the connected wallet and sends through devnet', async () => {
    const { address } = await generateKeyPairSigner()
    const sign = vi.fn()
    const o = await ownerOf({ address, sign })
    expect(o.wallet).toBe(true)
    expect(o.signer.address).toBe(address)
    expect(storage.getString('practice-seed')).toBeUndefined()
    const ix = { programAddress: address, accounts: [], data: new Uint8Array() }
    expect(await o.send([ix])).toBe('walletSig')
    expect(mocks.sendWithWallet).toHaveBeenCalledWith(mocks.rpc, o.signer, [ix], sign)
    expect(mocks.sendLocal).not.toHaveBeenCalled()
  })

  it('falls back to the session key without a wallet', async () => {
    const o = await ownerOf()
    expect(o.wallet).toBe(false)
    expect(o.signer.address).toBe((await sessionKey()).address)
    expect(await o.send([])).toBe('localSig')
    expect(mocks.sendLocal).toHaveBeenCalledWith(mocks.rpc, o.signer, [])
    expect(mocks.sendWithWallet).not.toHaveBeenCalled()
  })

  it('sends as a given key', async () => {
    const k = await generateKeyPairSigner()
    expect(await sendAs(k)([])).toBe('localSig')
    expect(mocks.sendLocal).toHaveBeenCalledWith(mocks.rpc, k, [])
  })
})
