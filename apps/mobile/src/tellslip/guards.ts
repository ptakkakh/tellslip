// Guards of an owner, and "Revoke all": close every guard and revoke every
// approval in one instruction.
import { type Address, type Rpc, type SolanaRpcApi, type TransactionSigner, getBase58Decoder, getBase64Encoder } from '@solana/kit'
import { type Guard, GUARD_DISCRIMINATOR, TELLSLIP_PROGRAM_ADDRESS, getGuardDecoder, revokeAllInstruction } from '@tellslip/sdk'

const b58 = getBase58Decoder()
const b64 = getBase64Encoder()

export async function guardsOf(rpc: Rpc<SolanaRpcApi>, owner: Address): Promise<{ address: Address; guard: Guard }[]> {
  const res = await rpc
    .getProgramAccounts(TELLSLIP_PROGRAM_ADDRESS, {
      encoding: 'base64',
      commitment: 'confirmed',
      filters: [
        { memcmp: { offset: 0n, bytes: b58.decode(GUARD_DISCRIMINATOR) as never, encoding: 'base58' } },
        { memcmp: { offset: 8n, bytes: owner as never, encoding: 'base58' } },
      ],
    })
    .send()
  return res.map((r) => ({ address: r.pubkey, guard: getGuardDecoder().decode(new Uint8Array(b64.encode(r.account.data[0]))) }))
}

export function revokeAll(owner: TransactionSigner, guards: { address: Address; guard: Guard }[]) {
  return revokeAllInstruction({ owner, guards: guards.map((g) => ({ guardAddress: g.address, tokenAccount: g.guard.ownerTokenAccount })) })
}
