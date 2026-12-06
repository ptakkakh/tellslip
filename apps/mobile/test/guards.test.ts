import { type Address, generateKeyPairSigner, getBase58Decoder, getBase64Decoder } from '@solana/kit'
import { GUARD_DISCRIMINATOR, TELLSLIP_PROGRAM_ADDRESS, getGuardEncoder } from '@tellslip/sdk'
import { describe, expect, it } from 'vitest'

import { guardsOf, revokeAll } from '../src/tellslip/guards'

const addr = async () => (await generateKeyPairSigner()).address

async function guardBytes(owner: Address, tokenAccount: Address) {
  return new Uint8Array(
    getGuardEncoder().encode({
      owner,
      mint: owner,
      pool: owner,
      ownerTokenAccount: tokenAccount,
      ownerQuoteAccount: owner,
      amount: 7n,
      quoteValue: 1n,
      quoteIndex: 0,
      armedSlot: 1n,
      expiresAt: 2n,
      lpBaseline: 0n,
      status: 0,
      conditionSince: 0n,
      trippedSlot: 0n,
      watched: [],
      bump: 255,
    }),
  )
}

describe('guardsOf', () => {
  it("asks for this owner's guards only and decodes them", async () => {
    const [owner, token, guard] = await Promise.all([addr(), addr(), addr()])
    const data = getBase64Decoder().decode(await guardBytes(owner, token))
    let asked: unknown[] = []
    const rpc = { getProgramAccounts: (...a: unknown[]) => ((asked = a), { send: async () => [{ pubkey: guard, account: { data: [data, 'base64'] } }] }) }
    const got = await guardsOf(rpc as never, owner)
    expect(got).toHaveLength(1)
    expect(got[0].address).toBe(guard)
    expect(got[0].guard).toMatchObject({ owner, ownerTokenAccount: token, amount: 7n })
    expect(asked).toEqual([
      TELLSLIP_PROGRAM_ADDRESS,
      {
        encoding: 'base64',
        commitment: 'confirmed',
        filters: [
          { memcmp: { offset: 0n, bytes: getBase58Decoder().decode(GUARD_DISCRIMINATOR), encoding: 'base58' } },
          { memcmp: { offset: 8n, bytes: owner, encoding: 'base58' } },
        ],
      },
    ])
  })
})

describe('revokeAll', () => {
  it('names every guard and its token account, writable', async () => {
    const owner = await generateKeyPairSigner()
    const [g1, t1, g2, t2] = await Promise.all([addr(), addr(), addr(), addr()])
    const decode = async (g: Address, t: Address) => ({ address: g, guard: (await import('@tellslip/sdk')).getGuardDecoder().decode(await guardBytes(owner.address, t)) })
    const ix = await revokeAll(owner, [await decode(g1, t1), await decode(g2, t2)])
    const tail = ix.accounts!.slice(-4)
    expect(tail.map((a) => a.address)).toEqual([g1, t1, g2, t2])
    expect(tail.every((a) => a.role === 1)).toBe(true)
  })
})
