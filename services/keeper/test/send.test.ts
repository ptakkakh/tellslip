// Building and sending transactions, over a fake RPC: the compute budget,
// the Jito tip with its don't-front marker, and confirmation.
import { type Address, generateKeyPairSigner, getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from '@solana/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Chain } from '../src/chain';
import { confirm } from '../src/practice';
import { DONT_FRONT, computeLimit, computePrice, send, tip } from '../src/send';

const BLOCKHASH = 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W';
const SYSTEM = '11111111111111111111111111111111' as Address;
const COMPUTE = 'ComputeBudget111111111111111111111111111111';

type Status = { err: unknown; confirmationStatus: string } | null;

function fakeChain(statuses: Status[] = []) {
  const sent: { wire: string; opts: unknown }[] = [];
  const pollTimes: number[] = [];
  const chain = {
    rpc: {
      getLatestBlockhash: (o: unknown) => ({ send: async () => (expect(o).toEqual({ commitment: 'confirmed' }), { value: { blockhash: BLOCKHASH, lastValidBlockHeight: 9n } }) }),
      sendTransaction: (wire: string, opts: unknown) => ({ send: async () => (sent.push({ wire, opts }), 'x') }),
      getSignatureStatuses: () => ({ send: async () => (pollTimes.push(Date.now()), { value: [statuses.length > 1 ? statuses.shift()! : (statuses[0] ?? null)] }) }),
    },
  } as unknown as Chain;
  return { chain, sent, polls: () => pollTimes.length, pollTimes };
}

/** The instructions of a sent transaction: program, accounts, data. */
function decode(wire: string) {
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
  // A v0 message: the decoder's type also covers v1, which has no instruction list.
  const m = getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as {
    staticAccounts: string[];
    instructions: { programAddressIndex: number; accountIndices?: number[]; data?: Uint8Array }[];
  };
  return m.instructions.map((i) => ({
    program: m.staticAccounts[i.programAddressIndex],
    accounts: (i.accountIndices ?? []).map((a) => m.staticAccounts[a]),
    data: [...(i.data ?? [])],
  }));
}

afterEach(() => vi.useRealTimers());

/** Runs fake time forward in 100 ms steps until `p` settles; signing is real
 * async work, so real turns of the event loop go in between. Returns the
 * outcome and the fake time it took. */
async function run<T>(p: Promise<T>) {
  const start = Date.now();
  let done = false;
  const out = p.then(
    (v) => ((done = true), { v }),
    (e: Error) => ((done = true), { e }),
  );
  while (!done) {
    await new Promise((r) => setImmediate(r));
    await vi.advanceTimersByTimeAsync(100);
  }
  return { ...(await out), ms: Date.now() - start };
}
const fake = () => vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

describe('compute budget', () => {
  it('encodes the unit limit and the price little-endian', () => {
    expect(computeLimit(400_000)).toEqual({ programAddress: COMPUTE, data: Uint8Array.of(2, 0x80, 0x1a, 0x06, 0x00) });
    expect(computePrice(50_000n)).toEqual({ programAddress: COMPUTE, data: Uint8Array.of(3, 0x50, 0xc3, 0, 0, 0, 0, 0, 0) });
  });
});

describe('tip', () => {
  it('transfers lamports and names the read-only marker', async () => {
    const [from, to] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const t = tip(from.address, to.address, 0x0102n);
    expect(t.programAddress).toBe(SYSTEM);
    expect(t.accounts).toEqual([
      { address: from.address, role: 3 },
      { address: to.address, role: 1 },
      { address: DONT_FRONT, role: 0 },
    ]);
    expect([...t.data!]).toEqual([2, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0]);
  });
});

describe('send', () => {
  it('puts the budget first, then the instructions, and sends with preflight', async () => {
    const payer = await generateKeyPairSigner();
    const f = fakeChain();
    const ix = { programAddress: SYSTEM, accounts: [], data: Uint8Array.of(9) };
    const sig = await send(f.chain, payer, [ix], { units: 1_000, microLamports: 7n });
    expect(sig).toBeTypeOf('string');
    expect(f.sent[0].opts).toEqual({ encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed' });
    const ixs = decode(f.sent[0].wire);
    expect(ixs.map((i) => i.data)).toEqual([[...computeLimit(1_000).data!], [...computePrice(7n).data!], [9]]);
  });

  it('adds the tip last, only when it pays something', async () => {
    const [payer, to] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const f = fakeChain();
    await send(f.chain, payer, [], { units: 1, microLamports: 1n, tip: { to: to.address, lamports: 5n } });
    const ixs = decode(f.sent[0].wire);
    expect(ixs).toHaveLength(3);
    expect(ixs[2].accounts).toEqual([payer.address, to.address, DONT_FRONT]);
    await send(f.chain, payer, [], { units: 1, microLamports: 1n, tip: { to: to.address, lamports: 0n } });
    expect(decode(f.sent[1].wire)).toHaveLength(2);
  });
});

describe('confirm', () => {
  const ix = { programAddress: SYSTEM, accounts: [], data: Uint8Array.of(1) };

  it('waits for confirmed or finalized, polling every half second', async () => {
    fake();
    const payer = await generateKeyPairSigner();
    const f = fakeChain([null, { err: null, confirmationStatus: 'processed' }, { err: null, confirmationStatus: 'finalized' }]);
    const r = await run(confirm(f.chain, payer, [ix]));
    const sig = (r as { v: string }).v;
    expect(f.polls()).toBe(3);
    // Between polls, not from the start: signing runs on real time while the
    // stepped clock keeps moving.
    const gaps = f.pollTimes.slice(1).map((t, i) => t - f.pollTimes[i]);
    expect(gaps).toHaveLength(2);
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(500);
      expect(g).toBeLessThan(600);
    }
    expect(r.ms).toBeGreaterThanOrEqual(1_000);
    expect(f.sent[0].opts).toEqual({ encoding: 'base64', preflightCommitment: 'confirmed' });
    const ixs = decode(f.sent[0].wire);
    expect(ixs[0].data).toEqual([...computeLimit(400_000).data!]);
    expect(sig).toBeTypeOf('string');
    const f2 = fakeChain([{ err: null, confirmationStatus: 'confirmed' }]);
    await run(confirm(f2.chain, payer, [ix], 123));
    expect(decode(f2.sent[0].wire)[0].data).toEqual([...computeLimit(123).data!]);
  });

  it('throws with the error of a failed transaction', async () => {
    const payer = await generateKeyPairSigner();
    const f = fakeChain([{ err: { InstructionError: [0, { Custom: 6003 }] }, confirmationStatus: 'confirmed' }]);
    await expect(confirm(f.chain, payer, [ix])).rejects.toThrow(/ failed: \{"InstructionError":\[0,\{"Custom":6003\}\]\}$/);
  });

  it('gives up after 60 polls', async () => {
    fake();
    const payer = await generateKeyPairSigner();
    const f = fakeChain([{ err: null, confirmationStatus: 'processed' }]);
    const r = await run(confirm(f.chain, payer, [ix]));
    expect((r as { e: Error }).e.message).toMatch(/ not confirmed in 30 s$/);
    expect(f.polls()).toBe(60);
    expect(r.ms).toBeGreaterThanOrEqual(30_000);
  });
});
