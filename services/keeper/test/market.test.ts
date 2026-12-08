// The devnet market over a fake chain, with sending replaced: how a coin is
// launched, the faucet, the dump stages, the buy-back, and the schedule that
// makes insiders sell on their own after a guard is armed.
import { type Address, type Instruction, generateKeyPairSigner } from '@solana/kit';
import { GUARD_LIFETIME_SECS, type Guard, STATUS_ARMED, STATUS_TRIPPED, amountOut } from '@tellslip/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeChain } from './fake-chain';

const sent: { payer: string; ixs: Instruction[] }[] = [];
vi.mock('../src/practice', async (orig) => {
  const real = await orig<typeof import('../src/practice')>();
  return {
    ...real,
    confirm: async (_chain: unknown, payer: { address: string }, ixs: Instruction[]) => {
      sent.push({ payer: payer.address, ixs });
      return `sig${sent.length}`;
    },
  };
});

const { FAUCET_LAMPORTS, FAUCET_QUOTE, INSIDER_TOKENS, Market, POOL_BASE, POOL_QUOTE, armedAt, createMarketCoin, delayFor, parseMarket, quoteFor } = await import('../src/market');
type MarketCoin = import('../src/market').MarketCoin;

const fresh = async () => (await generateKeyPairSigner()).address;
let funder: Awaited<ReturnType<typeof generateKeyPairSigner>>;
let OWNER: Address, QUOTE: Address;

beforeAll(async () => {
  funder = await generateKeyPairSigner();
  [OWNER, QUOTE] = await Promise.all([fresh(), fresh()]);
});
beforeEach(() => {
  sent.length = 0;
});

/** A fake chain that also answers balances, rent and token balances. */
function chain(lamports = 0n) {
  const f = new FakeChain();
  Object.assign(f.rpc, {
    getBalance: () => ({ send: async () => ({ value: lamports }) }),
    getMinimumBalanceForRentExemption: () => ({ send: async () => 1_461_600n }),
    getTokenAccountBalance: () => ({ send: async () => ({ value: { amount: '1000' } }) }),
  });
  return f;
}

async function coin(f: FakeChain): Promise<MarketCoin> {
  const w = async (role: 'creator' | 'insider' | 'early', target: bigint) => {
    const k = await generateKeyPairSigner();
    return { secret: [] as number[], address: k.address, tokenAccount: await fresh(), quoteAccount: await fresh(), class: role === 'early' ? 1 : 0, role, target: target.toString() };
  };
  const c: MarketCoin = {
    cluster: 'devnet',
    symbol: 'FERN',
    mint: await fresh(),
    quoteMint: QUOTE,
    pool: await fresh(),
    lpMint: await fresh(),
    baseVault: await fresh(),
    quoteVault: await fresh(),
    observation: await fresh(),
    wallets: [await w('creator', INSIDER_TOKENS), await w('insider', INSIDER_TOKENS), await w('insider', INSIDER_TOKENS), await w('early', 1_000n), await w('early', 1_000n)],
  };
  f.token(c.baseVault, c.mint, c.pool, POOL_BASE);
  f.token(c.quoteVault, QUOTE, c.pool, POOL_QUOTE);
  return c;
}

/** Real throwaway secrets, so the market can sign for its wallets. */
async function withSecrets(c: MarketCoin) {
  const { newWallet } = await import('../src/practice');
  for (const w of c.wallets) {
    const k = await newWallet();
    w.secret = k.secret;
    w.address = k.signer.address;
  }
  return c;
}

const guard = (mint: Address, status: number, armedSecs: number): Guard =>
  ({ mint, status, expiresAt: BigInt(armedSecs + GUARD_LIFETIME_SECS) }) as unknown as Guard;

describe('market math', () => {
  it('fixes each guard delay within the range', () => {
    const a = delayFor('mint', 'g1', 120, 900);
    expect(a).toBe(delayFor('mint', 'g1', 120, 900));
    const all = Array.from({ length: 200 }, (_, i) => delayFor('mint', `g${i}`, 120, 125));
    expect(Math.min(...all)).toBe(120);
    expect(Math.max(...all)).toBe(125);
    expect(delayFor('m', 'g', 7, 7)).toBe(7);
  });

  it('reads the arming time back from the expiry', () => {
    expect(armedAt(guard('m' as Address, 0, 1_000))).toBe(1_000);
  });

  it('pays enough quote for the tokens wanted, and refuses the whole reserve', () => {
    const spend = quoteFor(1_000_000n, 1_000n, 100_000n);
    // After the 0.25% fee the pool still gives at least what was asked.
    expect(amountOut(1_000n, 1_000_000n, (spend * 9_975n) / 10_000n)).toBeGreaterThanOrEqual(100_000n);
    expect(spend).toBeLessThan(115n);
    expect(() => quoteFor(10n, 10n, 10n)).toThrow(/does not hold/);
  });

  it('keeps only the coins of the cluster', () => {
    const json = JSON.stringify([{ cluster: 'devnet', mint: OWNER }, { cluster: 'localnet', mint: OWNER }]);
    expect(parseMarket(json, 'devnet')).toHaveLength(1);
    expect(() => parseMarket('{}', 'devnet')).toThrow(/array/);
  });
});

describe('createMarketCoin', () => {
  it('launches like a real coin: mint, gifts before trading, the creator opens the pool, early buyers after', async () => {
    const f = chain();
    const sol = await generateKeyPairSigner();
    const wait = vi.fn(async () => {});
    const c = await createMarketCoin(f.asChain(), 'devnet', { sol, quoteAuthority: funder, quoteMint: QUOTE, symbol: 'FERN', wait });
    expect(c).toMatchObject({ cluster: 'devnet', symbol: 'FERN', quoteMint: QUOTE });
    expect(c.wallets.map((w) => w.role)).toEqual(['creator', 'insider', 'insider', 'early', 'early', 'early', 'early']);
    const creator = c.wallets[0].address;
    // Who pays each transaction: the SOL, the creator x2, quote, the creator x2, the watch, four buys of two each.
    expect(sent.map((s) => s.payer)).toEqual([sol.address, creator, creator, funder.address, creator, creator, funder.address, ...Array(8).fill(funder.address)]);
    // Each early buyer gets its quote before it buys.
    expect(sent.slice(7).map((s) => s.ixs.length)).toEqual([3, 1, 3, 1, 3, 1, 3, 1]);
    expect(wait).toHaveBeenCalledWith(3_000);
    // The early buyers' targets are what they got; the fake holds none.
    expect(c.wallets.slice(3).map((w) => w.target)).toEqual(['0', '0', '0', '0']);
    expect(c.wallets.slice(0, 3).map((w) => w.target)).toEqual(Array(3).fill(INSIDER_TOKENS.toString()));
  });
});

describe('Market', () => {
  it('lists coins with their reserves', async () => {
    const f = chain();
    const c = await coin(f);
    const m = new Market(f.asChain(), funder, [c], { minDelayS: 1, maxDelayS: 1 });
    expect(await m.list()).toEqual([{ symbol: 'FERN', mint: c.mint, pool: c.pool, quoteMint: QUOTE, base: POOL_BASE.toString(), quote: POOL_QUOTE.toString() }]);
    f.accounts.delete(c.baseVault);
    f.accounts.delete(c.quoteVault);
    expect(await m.list()).toMatchObject([{ base: '0', quote: '0' }]);
    expect(() => new Market(f.asChain(), funder, [], { minDelayS: 1, maxDelayS: 1 })).toThrow(/No market/);
  });

  it('gives quote, and SOL only up to what fees need', async () => {
    const f = chain(FAUCET_LAMPORTS - 5n);
    const m = new Market(f.asChain(), funder, [await coin(f)], { minDelayS: 1, maxDelayS: 1 });
    const out = await m.faucet(OWNER);
    expect(out).toMatchObject({ quoteMint: QUOTE, amount: FAUCET_QUOTE.toString(), signature: 'sig1' });
    expect(sent[0].ixs).toHaveLength(3);
    sent.length = 0;
    const rich = new Market(chain(FAUCET_LAMPORTS).asChain(), funder, m.coins, { minDelayS: 1, maxDelayS: 1 });
    await rich.faucet(OWNER);
    expect(sent[0].ixs).toHaveLength(2);
  });

  it('sells 30% of the insiders first, then the rest and 90% of the early buyers', async () => {
    const f = chain();
    const c = await withSecrets(await coin(f));
    for (const w of c.wallets) f.token(w.tokenAccount, c.mint, w.address, 1_000n);
    f.accounts.delete(c.wallets[2].tokenAccount);
    const m = new Market(f.asChain(), funder, [c], { minDelayS: 1, maxDelayS: 1 });
    expect(await m.sell(c, 'start')).toHaveLength(2);
    const amounts = () => sent.map((s) => new DataView(s.ixs[0].data!.buffer, s.ixs[0].data!.byteOffset).getBigUint64(8, true));
    expect(amounts()).toEqual([300n, 300n]);
    sent.length = 0;
    expect(await m.sell(c, 'rest')).toHaveLength(4);
    expect(amounts()).toEqual([1_000n, 1_000n, 900n, 900n]);
  });

  it('buys back only the wallets that are short', async () => {
    const f = chain();
    const c = await withSecrets(await coin(f));
    f.token(c.wallets[0].tokenAccount, c.mint, c.wallets[0].address, INSIDER_TOKENS);
    f.token(c.wallets[1].tokenAccount, c.mint, c.wallets[1].address, (INSIDER_TOKENS * 95n) / 100n);
    f.token(c.wallets[2].tokenAccount, c.mint, c.wallets[2].address, INSIDER_TOKENS / 2n);
    f.token(c.wallets[3].tokenAccount, c.mint, c.wallets[3].address, 1_000n);
    const m = new Market(f.asChain(), funder, [c], { minDelayS: 1, maxDelayS: 1 });
    // The third insider and the second early buyer, whose account is gone.
    expect(await m.recover(c)).toHaveLength(2);
    expect(sent.map((s) => s.ixs.length)).toEqual([1, 1, 1, 1]);
    f.accounts.delete(c.baseVault);
    f.accounts.delete(c.quoteVault);
    await expect(m.recover(c)).rejects.toThrow(/does not hold/);
  });

  it('does its own chain work when not given other ops', async () => {
    const f = chain();
    const c = await withSecrets(await coin(f));
    const m = new Market(f.asChain(), funder, [c], { minDelayS: 1, maxDelayS: 1 });
    expect(await m.ops.sell(c, 'start')).toEqual([]);
    expect(await m.ops.recover(c)).toHaveLength(5);
  });

  describe('step', () => {
    async function market(o: { restAfterS?: number; restByS?: number } = {}) {
      const f = chain();
      const c = await coin(f);
      const ops = { sell: vi.fn(async () => ['s']), recover: vi.fn(async () => [] as string[]) };
      const log = vi.fn();
      const m = new Market(f.asChain(), funder, [c], { minDelayS: 100, maxDelayS: 100, log, ...o }, ops);
      const g = (status: number, armed: number, address = 'G1') => ({ address: address as Address, guard: guard(c.mint, status, armed) });
      return { c, m, ops, g, log };
    }

    it('checks the wallets once at start, but not while a guard is selling', async () => {
      const a = await market();
      a.ops.recover.mockResolvedValueOnce(['r']);
      await a.m.step([], 0);
      await a.m.step([], 0);
      expect(a.ops.recover).toHaveBeenCalledTimes(1);
      expect(a.log).toHaveBeenCalledWith(expect.objectContaining({ event: 'market_recovered' }));
      const b = await market();
      await b.m.step([b.g(STATUS_TRIPPED, 0)], 0);
      expect(b.ops.recover).not.toHaveBeenCalled();
    });

    it('dumps once the delay after the earliest armed guard is up', async () => {
      const { m, ops, g, c, log } = await market();
      const guards = [g(STATUS_ARMED, 1_000, 'G1'), g(STATUS_ARMED, 1_050, 'G2'), { address: 'G3' as Address, guard: guard(OWNER, STATUS_ARMED, 0) }];
      await m.step(guards, 1_099);
      expect(ops.sell).not.toHaveBeenCalled();
      await m.step(guards, 1_100);
      expect(ops.sell).toHaveBeenCalledWith(c, 'start');
      expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'market_dump', mint: c.mint }));
    });

    it('waits for no guard on the coin, and after a restart dumps an old guard at once', async () => {
      const { m, ops, g } = await market();
      await m.step([], 5_000);
      await m.step([g(STATUS_TRIPPED, 0)], 5_000);
      expect(ops.sell).not.toHaveBeenCalled();
      await m.step([g(STATUS_ARMED, 0)], 5_000);
      expect(ops.sell).toHaveBeenCalledTimes(1);
    });

    it('finishes the dump after the guards sold, buys back, and starts over', async () => {
      const { m, ops, g, c, log } = await market({ restAfterS: 60, restByS: 300 });
      await m.step([g(STATUS_ARMED, 0)], 100);
      // Still selling at 60 s: wait. Sold by 61 s: the rest.
      await m.step([g(STATUS_TRIPPED, 0)], 160);
      await m.step([], 159);
      expect(ops.sell).toHaveBeenCalledTimes(1);
      await m.step([], 160);
      expect(ops.sell).toHaveBeenLastCalledWith(c, 'rest');
      expect(ops.recover).toHaveBeenCalledTimes(2);
      expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'market_rest', recovered: 0 }));
      // A guard armed before the cycle ended counts from its end.
      await m.step([g(STATUS_ARMED, 0, 'G9')], 259);
      expect(ops.sell).toHaveBeenCalledTimes(2);
      await m.step([g(STATUS_ARMED, 0, 'G9')], 260);
      expect(ops.sell).toHaveBeenCalledTimes(3);
    });

    it('finishes the dump by the deadline even while a guard is still selling', async () => {
      const { m, ops, g } = await market({ restAfterS: 60, restByS: 300 });
      await m.step([g(STATUS_ARMED, 0)], 100);
      await m.step([g(STATUS_TRIPPED, 0)], 399);
      expect(ops.sell).toHaveBeenCalledTimes(1);
      await m.step([g(STATUS_TRIPPED, 0)], 400);
      expect(ops.sell).toHaveBeenCalledTimes(2);
    });

    it('uses one minute and five minutes when not told', async () => {
      const { m, ops, g } = await market();
      await m.step([g(STATUS_ARMED, 0)], 100);
      await m.step([], 159);
      expect(ops.sell).toHaveBeenCalledTimes(1);
      await m.step([], 160);
      expect(ops.sell).toHaveBeenCalledTimes(2);
      const b = await market();
      await b.m.step([b.g(STATUS_ARMED, 0)], 100);
      await b.m.step([b.g(STATUS_TRIPPED, 0)], 399);
      await b.m.step([b.g(STATUS_TRIPPED, 0)], 400);
      expect(b.ops.sell).toHaveBeenCalledTimes(2);
    });

    it('logs nowhere without a log', async () => {
      const f = chain();
      const c = await coin(f);
      const ops = { sell: vi.fn(async () => ['s']), recover: vi.fn(async () => ['r']) };
      const m = new Market(f.asChain(), funder, [c], { minDelayS: 0, maxDelayS: 0 }, ops);
      await m.step([{ address: 'G' as Address, guard: guard(c.mint, STATUS_ARMED, 0) }], 10);
      expect(ops.sell).toHaveBeenCalledTimes(1);
    });
  });
});
