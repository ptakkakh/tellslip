// Builds, signs and sends one transaction. Confirmation is the next tick's
// read: a guard that sold is gone, one that did not is decided again.
import {
  type Address,
  type Instruction,
  type KeyPairSigner,
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from '@solana/kit';

import type { Chain } from './chain';

const COMPUTE_BUDGET = address('ComputeBudget111111111111111111111111111111');
const SYSTEM = address('11111111111111111111111111111111');
/** Any account starting with this, read-only, asks Jito not to sandwich the transaction. */
export const DONT_FRONT = address('jitodontfront111111111111111111111111111111');

function u32(n: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}
function u64(n: bigint) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
}

export const computeLimit = (units: number): Instruction => ({
  programAddress: COMPUTE_BUDGET,
  data: Uint8Array.of(2, ...u32(units)),
});
export const computePrice = (microLamports: bigint): Instruction => ({
  programAddress: COMPUTE_BUDGET,
  data: Uint8Array.of(3, ...u64(microLamports)),
});

/** A tip to a Jito tip account, carrying the don't-front marker. */
export function tip(from: Address, to: Address, lamports: bigint): Instruction {
  return {
    programAddress: SYSTEM,
    accounts: [
      { address: from, role: AccountRole.WRITABLE_SIGNER },
      { address: to, role: AccountRole.WRITABLE },
      { address: DONT_FRONT, role: AccountRole.READONLY },
    ],
    data: Uint8Array.of(2, 0, 0, 0, ...u64(lamports)),
  };
}

export type SendOptions = { units: number; microLamports: bigint; tip?: { to: Address; lamports: bigint } };

export async function send(chain: Chain, payer: KeyPairSigner, ixs: Instruction[], o: SendOptions): Promise<string> {
  const { value: blockhash } = await chain.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const all = [computeLimit(o.units), computePrice(o.microLamports), ...ixs];
  if (o.tip && o.tip.lamports > 0n) all.push(tip(payer.address, o.tip.to, o.tip.lamports));
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(all, m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  const wire = getBase64EncodedWireTransaction(signed);
  await chain.rpc.sendTransaction(wire, { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed' }).send();
  return getSignatureFromTransaction(signed);
}
