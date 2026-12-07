import {
  type Address,
  type Instruction,
  type Signature,
  type Transaction,
  createNoopSigner,
  generateKeyPairSigner,
  getBase58Decoder,
  getTransactionCodec,
  signBytes,
  signTransaction,
} from '@solana/kit'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { confirmed, sendLocal, sendWithWallet } from '../src/tellslip/send'

const BLOCKHASH = 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W'
type Status = { err: unknown; confirmationStatus: string } | null

function fakeRpc(statuses: Status[]) {
  const sent: { wire: string; opts: unknown }[] = []
  const asked: unknown[] = []
  const rpc = {
    getLatestBlockhash: (o: unknown) => ({ send: async () => (expect(o).toEqual({ commitment: 'confirmed' }), { value: { blockhash: BLOCKHASH, lastValidBlockHeight: 100n } }) }),
    sendTransaction: (wire: string, opts: unknown) => ({ send: async () => (sent.push({ wire, opts }), 'sig') }),
    getSignatureStatuses: (sigs: unknown) => ({ send: async () => (asked.push(sigs), { value: [statuses.length > 1 ? statuses.shift()! : statuses[0]] }) }),
  }
  return { rpc: rpc as never, sent, asked }
}

afterEach(() => vi.useRealTimers())

describe('sendLocal', () => {
  it('signs with the local key, sends base64 and waits for confirmation', async () => {
    const payer = await generateKeyPairSigner()
    const ix: Instruction = { programAddress: '11111111111111111111111111111111' as Address, accounts: [], data: new Uint8Array([2, 0, 0, 0]) }
    const f = fakeRpc([{ err: null, confirmationStatus: 'confirmed' }])
    const sig = await sendLocal(f.rpc, payer, [ix])
    expect(f.sent).toHaveLength(1)
    expect(f.sent[0].opts).toEqual({ encoding: 'base64', preflightCommitment: 'confirmed' })
    expect(Buffer.from(f.sent[0].wire, 'base64').length).toBeGreaterThan(64)
    expect(f.asked).toEqual([[sig]])
  })
})

describe('sendWithWallet', () => {
  const ix: Instruction = { programAddress: '11111111111111111111111111111111' as Address, accounts: [], data: new Uint8Array([2, 0, 0, 0]) }

  it('asks the wallet to sign the whole transaction, then sends it itself', async () => {
    const key = await generateKeyPairSigner()
    const payer = createNoopSigner(key.address)
    let unsigned: Transaction | undefined
    // The wallet returns its own object; the codec turns it into a Transaction.
    const sign = vi.fn(async (tx: Transaction) => ((unsigned = tx), { ...(await signTransaction([key.keyPair], tx)), extra: 1 } as Transaction))
    const f = fakeRpc([{ err: null, confirmationStatus: 'finalized' }])
    const sig = await sendWithWallet(f.rpc, payer, [ix], sign)
    expect(sign).toHaveBeenCalledTimes(1)
    expect(Object.keys(unsigned!.signatures)).toEqual([key.address])
    expect(unsigned!.signatures[key.address]).toBeNull()
    expect(f.sent).toHaveLength(1)
    expect(f.sent[0].opts).toEqual({ encoding: 'base64', preflightCommitment: 'confirmed' })
    const sent = getTransactionCodec().decode(Buffer.from(f.sent[0].wire, 'base64'))
    expect(getBase58Decoder().decode(sent.signatures[key.address]!)).toBe(sig)
    expect(f.asked).toEqual([[sig]])
  })

  it('sends nothing when the wallet signs with another account', async () => {
    const payer = createNoopSigner((await generateKeyPairSigner()).address)
    const other = await generateKeyPairSigner()
    const f = fakeRpc([{ err: null, confirmationStatus: 'confirmed' }])
    // The new key's signature lands in the slot the transaction gives the payer.
    const sign = async (tx: Transaction) => ({ ...tx, signatures: { [payer.address]: await signBytes(other.keyPair.privateKey, tx.messageBytes) } }) as Transaction
    await expect(sendWithWallet(f.rpc, payer, [ix], sign)).rejects.toThrow('The wallet signed with another account. Connect it again.')
    expect(f.sent).toHaveLength(0)
  })

  it('sends nothing when the wallet hands it back unsigned', async () => {
    const payer = createNoopSigner((await generateKeyPairSigner()).address)
    const f = fakeRpc([{ err: null, confirmationStatus: 'confirmed' }])
    await expect(sendWithWallet(f.rpc, payer, [ix], async (tx) => tx)).rejects.toThrow('The wallet did not sign')
    expect(f.sent).toHaveLength(0)
  })
})

describe('confirmed', () => {
  const sig = 'sig' as Signature

  it('polls until confirmed or finalized', async () => {
    vi.useFakeTimers()
    const f = fakeRpc([null, { err: null, confirmationStatus: 'processed' }, { err: null, confirmationStatus: 'finalized' }])
    const done = confirmed(f.rpc, sig)
    await vi.advanceTimersByTimeAsync(699)
    expect(f.asked).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(f.asked).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(700)
    await done
    expect(f.asked).toHaveLength(3)
  })

  it('throws on a refused transaction', async () => {
    const f = fakeRpc([{ err: { InstructionError: [0, 'Custom'] }, confirmationStatus: 'confirmed' }])
    await expect(confirmed(f.rpc, sig)).rejects.toThrow('The transaction was refused')
  })

  it('gives up after the timeout', async () => {
    vi.useFakeTimers()
    const f = fakeRpc([{ err: null, confirmationStatus: 'processed' }])
    const done = confirmed(f.rpc, sig, 2_000).catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(2_100)
    expect(await done).toBe('No confirmation in time')
    expect(f.asked).toHaveLength(3)
  })

  it('waits 45 seconds by default', async () => {
    vi.useFakeTimers()
    const f = fakeRpc([null])
    const done = confirmed(f.rpc, sig).catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(44_000)
    expect(f.asked.length).toBe(63)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(await done).toBe('No confirmation in time')
  })
})
