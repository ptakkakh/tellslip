// Watch-list candidates from chain history, over a fake RPC with a pool's
// creation, first-slot buys, gifts before the first trade and top holders.
import { type Address, generateKeyPairSigner } from '@solana/kit';
import { TOKEN_PROGRAM, WSOL, ata } from '@tellslip/sdk';
import { beforeAll, describe, expect, it } from 'vitest';

import { History } from '../src/shadow/history';
import { FakeChain, parsedTx } from './fake-chain';

const BURN = '1nc1nerator11111111111111111111111111111111' as Address;
const fresh = async () => (await generateKeyPairSigner()).address;

let X: Address, C: Address, B: Address, R: Address, R2: Address, A: Address, H: Address, H2: Address, H3: Address, P: Address, M: Address, Q: Address, BV: Address, QV: Address;
let cAta: Address, bAcct: Address, rAcct: Address, r2Acct: Address, aAcct: Address, hAta: Address, hQuote: Address, h2Ata: Address, h3Ata: Address, pAta: Address, burnAta: Address;

beforeAll(async () => {
  [X, C, B, R, R2, A, H, H2, H3, P, M, Q, BV, QV, bAcct, rAcct, r2Acct, aAcct, hQuote] = await Promise.all(Array.from({ length: 19 }, fresh));
  [cAta, hAta, h2Ata, h3Ata, pAta, burnAta] = await Promise.all([C, H, H2, H3, P, BURN].map((o) => ata(o, M, TOKEN_PROGRAM)));
});

function world(opts: { authority?: boolean } = {}) {
  const f = new FakeChain();
  const t = (slot: bigint, signature: string, err: unknown = null) => ({ signature, slot, blockTime: 1_765_000_000n + slot, err });
  // Pool signatures, newest first.
  f.sigs.set(P, [t(200n, 'late'), t(101n, 'buy'), t(101n, 'failed', { e: 1 }), t(102n, 'too-late-for-first-slots'), t(100n, 'create')]);
  f.txs.set(
    'create',
    parsedTx({
      slot: 100n,
      signer: C,
      pre: [{ account: cAta, owner: C, mint: M, amount: 2000n }],
      post: [
        { account: cAta, owner: C, mint: M, amount: 1000n },
        { account: BV, owner: P, mint: M, amount: 1000n },
        { account: QV, owner: P, mint: Q, amount: 500n },
      ],
    }),
  );
  f.txs.set('buy', parsedTx({ slot: 101n, signer: B, post: [{ account: bAcct, owner: B, mint: M, amount: 100n }] }));
  f.txs.set('too-late-for-first-slots', parsedTx({ slot: 102n, signer: R, post: [{ account: rAcct, owner: R, mint: M, amount: 1n }] }));
  // Before the first trade: the creator gives to R, the mint authority to R2.
  f.sigs.set(C, [t(90n, 'give'), t(80n, 'unrelated'), t(70n, 'give-failed', { e: 1 })]);
  f.txs.set(
    'give',
    parsedTx({
      slot: 90n,
      signer: C,
      pre: [{ account: cAta, owner: C, mint: M, amount: 2050n }],
      post: [
        { account: cAta, owner: C, mint: M, amount: 2000n },
        { account: rAcct, owner: R, mint: M, amount: 50n },
      ],
    }),
  );
  f.txs.set('unrelated', parsedTx({ slot: 80n, signer: C, post: [{ account: rAcct, owner: R, mint: Q, amount: 5n }] }));
  f.sigs.set(A, [t(85n, 'mint-gift')]);
  f.txs.set(
    'mint-gift',
    parsedTx({
      slot: 85n,
      signer: A,
      pre: [{ account: aAcct, owner: A, mint: M, amount: 30n }],
      post: [
        { account: aAcct, owner: A, mint: M, amount: 0n },
        { account: r2Acct, owner: R2, mint: M, amount: 30n },
      ],
    }),
  );
  f.mint(M, opts.authority === false ? null : A);
  // H bought 200 for 100 quote tokens; H3's oldest transactions show no buy.
  f.sigs.set(hAta, [t(300n, 'h-later'), t(150n, 'h-buy'), t(140n, 'h-nometa')]);
  f.txs.set(
    'h-buy',
    parsedTx({
      slot: 150n,
      signer: H,
      pre: [{ account: hQuote, owner: H, mint: Q, amount: 1000n }],
      post: [
        { account: hQuote, owner: H, mint: Q, amount: 900n },
        { account: hAta, owner: H, mint: M, amount: 200n },
      ],
    }),
  );
  f.txs.set('h-nometa', parsedTx({ slot: 140n, signer: H, noMeta: true }));
  f.txs.set('h-later', parsedTx({ slot: 300n, signer: H, post: [{ account: hAta, owner: H, mint: M, amount: 250n }] }));
  f.sigs.set(h3Ata, [t(160n, 'h3-gift')]);
  f.txs.set('h3-gift', parsedTx({ slot: 160n, signer: C, post: [{ account: h3Ata, owner: H3, mint: M, amount: 10n }] }));
  // Balances now.
  for (const [acct, owner, amount] of [
    [cAta, C, 1000n],
    [bAcct, B, 100n],
    [rAcct, R, 50n],
    [r2Acct, R2, 30n],
    [hAta, H, 250n],
    [h2Ata, H2, 70n],
    [pAta, P, 5n],
    [burnAta, BURN, 9n],
  ] as const) {
    f.token(acct, M, owner, amount);
  }
  return f;
}

const input = (over: Partial<Parameters<History['candidates']>[0]> = {}) => ({
  pool: P,
  mint: M,
  quoteMint: Q,
  wsol: false,
  baseVault: BV,
  quoteVault: QV,
  tokenProgram: TOKEN_PROGRAM,
  topHolders: [
    { owner: H, fromCoinGecko: true },
    { owner: H3, fromCoinGecko: true },
    { owner: P, fromCoinGecko: true },
    { owner: BURN, fromCoinGecko: true },
  ],
  ...over,
});

describe('History.candidates', () => {
  it('finds the creator, first-slot buyers, gift recipients and top holders with their first buys', async () => {
    const f = world();
    const h = (await new History(f.asChain()).candidates(input()))!;
    expect(h).toMatchObject({ creator: C, firstSlot: 100n, firstT: 1_765_000_100, openingPrice: 0.5, truncated: false });
    const by = new Map(h.candidates.map((c) => [c.account, c]));
    expect(by.get(cAta)).toMatchObject({ owner: C, insider: 'creator', balance: 1000n, excluded: false });
    expect(by.get(bAcct)).toMatchObject({ owner: B, insider: 'first_slots', balance: 100n });
    expect(by.get(rAcct)).toMatchObject({ owner: R, insider: 'recipient', balance: 50n });
    expect(by.get(r2Acct)).toMatchObject({ owner: R2, insider: 'recipient', balance: 30n });
    expect(by.get(hAta)).toMatchObject({ owner: H, topHolder: true, fromCoinGecko: true, firstBuySecs: 50, firstBuyPrice: 0.5, balance: 250n });
    expect(by.get(h3Ata)).toMatchObject({ owner: H3, topHolder: true, firstBuySecs: undefined, firstBuyPrice: undefined, balance: 0n });
    expect(by.get(pAta)).toMatchObject({ owner: P, excluded: true });
    expect(by.get(burnAta)).toMatchObject({ owner: BURN, excluded: true });
    expect(by.has(aAcct)).toBe(false);
    expect(h.candidates).toHaveLength(8);
    // Gifts are looked up only before the first trade.
    const gifts = f.calls.filter((c) => c.method === 'getSignaturesForAddress' && (c.args[0] === C || c.args[0] === A));
    expect(gifts.map((c) => c.args[1])).toEqual([
      { limit: 200, before: 'create', commitment: 'confirmed' },
      { limit: 200, before: 'create', commitment: 'confirmed' },
    ]);
  });

  it('keeps the creator label when the creator is also a top holder', async () => {
    const h = (await new History(world().asChain()).candidates(input({ topHolders: [{ owner: C, fromCoinGecko: true }] })))!;
    expect(h.candidates.find((c) => c.account === cAta)).toMatchObject({ insider: 'creator', topHolder: true });
  });

  it('skips the mint authority when there is none', async () => {
    const f = world({ authority: false });
    const h = (await new History(f.asChain()).candidates(input()))!;
    expect(h.candidates.some((c) => c.account === r2Acct)).toBe(false);
    expect(f.calls.some((c) => c.args[0] === A)).toBe(false);
  });

  it('falls back to the largest token accounts without a CoinGecko list', async () => {
    const f = world();
    f.largest.set(M, [h2Ata, 'missing' as Address]);
    for (const top of [null, []]) {
      const h = (await new History(f.asChain()).candidates(input({ topHolders: top })))!;
      expect(h.candidates.find((c) => c.account === h2Ata)).toMatchObject({ owner: H2, topHolder: true, fromCoinGecko: false, balance: 70n });
    }
  });

  it('prices a first buy paid in SOL from the lamport change', async () => {
    const f = world();
    f.txs.set(
      'h-buy',
      parsedTx({
        slot: 150n,
        signer: H,
        lamports: { pre: [5_000n, 0n], post: [3_000n, 0n] },
        post: [{ account: hAta, owner: H, mint: M, amount: 200n }],
      }),
    );
    const h = (await new History(f.asChain()).candidates(input({ quoteMint: WSOL, wsol: true })))!;
    expect(h.candidates.find((c) => c.account === hAta)?.firstBuyPrice).toBe(10);
  });

  it('gives no opening price without a base deposit, and the signature time without a block time', async () => {
    const f = world();
    f.txs.set('create', parsedTx({ slot: 100n, blockTime: null, signer: C }));
    const h = (await new History(f.asChain()).candidates(input()))!;
    expect(h.openingPrice).toBe(0);
    expect(h.firstT).toBe(1_765_000_100);
  });

  it('returns nothing for a pool without a successful transaction or a readable creation', async () => {
    const f = new FakeChain();
    f.sigs.set(P, [{ signature: 'x', slot: 1n, blockTime: null, err: { e: 1 } }]);
    expect(await new History(f.asChain()).candidates(input())).toBeNull();
    f.sigs.set(P, [{ signature: 'create', slot: 1n, blockTime: null, err: null }]);
    expect(await new History(f.asChain()).candidates(input())).toBeNull();
    f.txs.set('create', parsedTx({ slot: 1n, signer: C, noMeta: true }));
    expect(await new History(f.asChain()).candidates(input())).toBeNull();
  });
});

describe('History.signatures', () => {
  it('pages back until a short page and marks a history past the page limit as truncated', async () => {
    const f = new FakeChain();
    f.sigs.set(X, Array.from({ length: 5 }, (_, i) => ({ signature: `s${i}`, slot: BigInt(10 - i), blockTime: null, err: null })));
    const h = new History(f.asChain());
    expect(await h.signatures(X, { limit: 2 })).toMatchObject({ truncated: false });
    expect((await h.signatures(X, { limit: 2 })).list.map((s) => s.signature)).toEqual(['s0', 's1', 's2', 's3', 's4']);
    const cut = await h.signatures(X, { limit: 2, pages: 2 });
    expect(cut.truncated).toBe(true);
    expect(cut.list).toHaveLength(4);
    expect((await h.signatures(X, { limit: 5 })).truncated).toBe(false);
    expect((await h.signatures(X, { limit: 5, pages: 1 })).truncated).toBe(true);
    expect((await h.signatures(X, { before: 's2' })).list.map((s) => s.signature)).toEqual(['s3', 's4']);
  });

  it('asks for confirmed pages of 1000 by default', async () => {
    const f = new FakeChain();
    await new History(f.asChain()).signatures(X);
    expect(f.calls[0].args[1]).toEqual({ limit: 1000, before: undefined, commitment: 'confirmed' });
  });
});

describe('History.deltas and spent', () => {
  it('nets each account\'s change in one mint, keeping the owner', () => {
    const t = parsedTx({
      slot: 1n,
      signer: 'S',
      pre: [
        { account: 'a', owner: 'o', mint: 'M', amount: 10n },
        { account: 'b', owner: 'p', mint: 'Q', amount: 3n },
      ],
      post: [{ account: 'a', owner: 'o', mint: 'M', amount: 4n }],
    });
    expect([...History.deltas(t as never, 'M')]).toEqual([['a', { owner: 'o', delta: -6n }]]);
    expect(History.spent(t as never, 'p', 'Q', false)).toBe(3n);
    expect(History.spent(t as never, 'nobody', 'Q', true)).toBe(0n);
  });

  it('reads an owner missing from the later balance from the earlier one', () => {
    const t = parsedTx({ slot: 1n, signer: 'S', pre: [{ account: 'a', owner: 'o', mint: 'M', amount: 1n }], post: [{ account: 'a', owner: '', mint: 'M', amount: 3n }] });
    (t.meta!.postTokenBalances[0] as { owner?: string }).owner = undefined;
    expect(History.deltas(t as never, 'M').get('a')).toEqual({ owner: 'o', delta: 2n });
    const empty = parsedTx({ slot: 1n, signer: 'S', noMeta: true });
    expect(History.deltas(empty as never, 'M').size).toBe(0);
    expect(History.spent(empty as never, 'S', 'M', true)).toBe(0n);
  });
});
