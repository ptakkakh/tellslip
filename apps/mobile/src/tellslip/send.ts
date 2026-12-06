import {
  type Instruction,
  type Rpc,
  type Signature,
  type SolanaRpcApi,
  type TransactionSigner,
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from '@solana/kit'

/** Signs with a local key (the practice session key), sends, waits for confirmation. */
export async function sendLocal(rpc: Rpc<SolanaRpcApi>, payer: TransactionSigner, ixs: Instruction[]): Promise<Signature> {
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  )
  const signed = await signTransactionMessageWithSigners(message)
  const signature = getSignatureFromTransaction(signed)
  await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' }).send()
  await confirmed(rpc, signature)
  return signature
}

export async function confirmed(rpc: Rpc<SolanaRpcApi>, signature: Signature, timeoutMs = 45_000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const { value } = await rpc.getSignatureStatuses([signature]).send()
    const s = value[0]
    if (s?.err) throw new Error('The transaction was refused')
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error('No confirmation in time')
}
