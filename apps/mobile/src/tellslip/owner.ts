// Who signs on devnet: the connected wallet, or without one a key kept on
// this phone, so a judge with no wallet and no SOL can still go through the
// whole flow. The key never leaves the phone and holds only devnet tokens.
import {
  type Address,
  type Instruction,
  type KeyPairSigner,
  type TransactionSigner,
  createKeyPairSignerFromPrivateKeyBytes,
  createNoopSigner,
} from '@solana/kit'

import { rpcFor } from './rpc'
import { type SignTransactions, sendLocal, sendWithWallet } from './send'
import { storage } from './storage'

const rpc = () => rpcFor('devnet')

/** The phone's own key, made once. Its seed keeps the name it had in practice. */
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

/** Sends the instructions signed by the owner: the session key or the wallet. */
export type Send = (ixs: Instruction[]) => Promise<string>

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
