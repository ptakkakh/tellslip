import { type Address, type Instruction, type Signature, generateKeyPairSigner } from '@solana/kit'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { confirmed, sendLocal } from '../src/tellslip/send'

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
