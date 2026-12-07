import {
  type Instruction,
  type Rpc,
  type Signature,
  type SolanaRpcApi,
  type Transaction,
  type TransactionSigner,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getPublicKeyFromAddress,
  getSignatureFromTransaction,
  getTransactionCodec,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  verifySignature,
} from '@solana/kit'

async function message(rpc: Rpc<SolanaRpcApi>, payer: TransactionSigner, ixs: Instruction[]) {
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  )
}

/** Signs with a local key (the practice session key), sends, waits for confirmation. */
export async function sendLocal(rpc: Rpc<SolanaRpcApi>, payer: TransactionSigner, ixs: Instruction[]): Promise<Signature> {
  return submit(rpc, await signTransactionMessageWithSigners(await message(rpc, payer, ixs)))
}

export type SignTransactions = (tx: Transaction) => Promise<Transaction>

/**
 * The wallet signs (Mobile Wallet Adapter) and the app sends, so the
 * transaction goes to the cluster the app names, whatever the wallet's own
 * RPC is. `payer` is the wallet's address as a signer that signs nothing.
 */
export async function sendWithWallet(rpc: Rpc<SolanaRpcApi>, payer: TransactionSigner, ixs: Instruction[], sign: SignTransactions): Promise<Signature> {
  const codec = getTransactionCodec()
  // Through the codec: the wallet hands back its own object.
  const signed = codec.decode(codec.encode(await sign(compileTransaction(await message(rpc, payer, ixs)))))
  const signature = signed.signatures[payer.address]
  if (!signature) throw new Error('The wallet did not sign')
  // A wallet that switched accounts signs with a key the transaction does not name.
  if (!(await verifySignature(await getPublicKeyFromAddress(payer.address), signature, signed.messageBytes))) {
    throw new Error('The wallet signed with another account. Connect it again.')
  }
  return submit(rpc, signed)
}

async function submit(rpc: Rpc<SolanaRpcApi>, signed: Transaction): Promise<Signature> {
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
