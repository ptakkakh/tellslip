// The devnet market: coins launched the way a real one is, so the guard sheet
// finds their insiders in chain history like it would on mainnet. A creator
// mints, hands tokens to two insiders before trading opens, opens a CPMM pool
// against the practice quote and burns the LP; four early buyers then buy in
// the first minute. Anyone can buy from the pool with quote from the faucet.
//
// Nobody else trades on devnet, so these wallets sell on their own: a few
// minutes after a guard is armed on a coin, its insiders start dumping, and
// after the sale they buy back so the coin can be used again. The delay comes
// from the guard's address and arming time, both on chain, so a restart of
// the keeper keeps the schedule. Never on mainnet: every key here is a
// throwaway.
import { createHash } from 'node:crypto';

import { type Address, type KeyPairSigner, address, createKeyPairSignerFromBytes, generateKeyPairSigner } from '@solana/kit';
import { GUARD_LIFETIME_SECS, type Guard, STATUS_ARMED, STATUS_TRIPPED, ata, getInitWatchInstructionAsync } from '@tellslip/sdk';

import { type Chain, tokenAccount } from './chain';
import {
  type PracticeCoin,
  type PracticeWallet,
  ataIx,
  burnIx,
  confirm,
  cpmmAddresses,
  cpmmInitIx,
  createMintIxs,
  mintToIx,
  newWallet,
  revokeMintIx,
  swapIx,
  transferIx,
  transferSol,
} from './practice';

const K = 1_000_000n;
const QUOTE = 1_000_000_000n;
export const POOL_BASE = 100_000_000n * K;
export const POOL_QUOTE = 100n * QUOTE;
export const INSIDER_TOKENS = 4_000_000n * K;
const EARLY_SPEND = (3n * QUOTE) / 2n;
/** What the faucet gives: practice quote to buy with, and SOL for fees and rent. */
export const FAUCET_QUOTE = 3n * QUOTE;
export const FAUCET_LAMPORTS = 30_000_000n;
const CREATOR_LAMPORTS = 300_000_000n;

export type Role = 'creator' | 'insider' | 'early';
export type MarketWallet = PracticeWallet & { role: Role; target: string };
export type MarketCoin = Omit<PracticeCoin, 'wallets'> & { symbol: string; wallets: MarketWallet[] };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A coin launched like a real one. `sol` pays the creator's SOL; the quote
 * authority mints the quote the creator and early buyers spend.
 */
export async function createMarketCoin(
  chain: Chain,
  cluster: string,
  o: { sol: KeyPairSigner; quoteAuthority: KeyPairSigner; quoteMint: Address; symbol: string; wait?: (ms: number) => Promise<void> },
): Promise<MarketCoin> {
  const { quoteAuthority: qa, quoteMint } = o;
  const creator = await newWallet();
  const insiders = [await newWallet(), await newWallet()];
  const early = [await newWallet(), await newWallet(), await newWallet(), await newWallet()];
  const c = creator.signer;
  await confirm(chain, o.sol, [transferSol(o.sol, c.address, CREATOR_LAMPORTS)]);

  // The creator mints the whole supply and nobody can mint again.
  const mint = await generateKeyPairSigner();
  const cb = await ataIx(c, c.address, mint.address);
  await confirm(chain, c, [...(await createMintIxs(chain, c, mint, 6)), cb.ix, mintToIx(mint.address, cb.address, c, POOL_BASE + 3n * INSIDER_TOKENS), revokeMintIx(mint.address, c)]);

  // Two insiders get their share before trading opens.
  const wallets: MarketWallet[] = [];
  const insiderIxs = [];
  for (const w of insiders) {
    const t = await ataIx(c, w.signer.address, mint.address);
    const q = await ataIx(c, w.signer.address, quoteMint);
    insiderIxs.push(t.ix, q.ix, transferIx(cb.address, t.address, c, INSIDER_TOKENS));
    wallets.push({ secret: w.secret, address: w.signer.address, tokenAccount: t.address, quoteAccount: q.address, class: 0, role: 'insider', target: INSIDER_TOKENS.toString() });
  }
  await confirm(chain, c, insiderIxs);

  // The creator opens the pool, so the pool's first transaction names it.
  const cq = await ataIx(qa, c.address, quoteMint);
  await confirm(chain, qa, [cq.ix, mintToIx(quoteMint, cq.address, qa, POOL_QUOTE)]);
  await confirm(chain, c, [await cpmmInitIx(c, mint.address, quoteMint, cb.address, cq.address, POOL_BASE, POOL_QUOTE)]);
  const addrs = await cpmmAddresses(mint.address, quoteMint);
  const lp = await ata(c.address, addrs.lpMint);
  const lpAmount = BigInt((await chain.rpc.getTokenAccountBalance(lp, { commitment: 'confirmed' }).send()).value.amount);
  await confirm(chain, c, [burnIx(lp, addrs.lpMint, c, lpAmount)]);
  await confirm(chain, qa, [await getInitWatchInstructionAsync({ payer: qa, poolState: addrs.pool }, { programAddress: chain.program })]);
  wallets.unshift({ secret: creator.secret, address: c.address, tokenAccount: cb.address, quoteAccount: cq.address, class: 0, role: 'creator', target: INSIDER_TOKENS.toString() });

  const coin: MarketCoin = {
    cluster,
    symbol: o.symbol,
    mint: mint.address,
    quoteMint,
    pool: addrs.pool,
    lpMint: addrs.lpMint,
    baseVault: await addrs.vault(mint.address),
    quoteVault: await addrs.vault(quoteMint),
    observation: addrs.observation,
    wallets,
  };

  // Early buyers, after the first slots so they read as early, not insiders.
  await (o.wait ?? pause)(3_000);
  for (const w of early) {
    const t = await ataIx(qa, w.signer.address, mint.address);
    const q = await ataIx(qa, w.signer.address, quoteMint);
    // The quote arrives first, so the buy shows what it paid.
    await confirm(chain, qa, [t.ix, q.ix, mintToIx(quoteMint, q.address, qa, EARLY_SPEND)]);
    await confirm(chain, qa, [await swapIx(coin as PracticeCoin, w.signer, q.address, t.address, EARLY_SPEND, false)]);
    const got = tokenAccount((await chain.many([t.address])).get(t.address))?.amount ?? 0n;
    wallets.push({ secret: w.secret, address: w.signer.address, tokenAccount: t.address, quoteAccount: q.address, class: 1, role: 'early', target: got.toString() });
  }
  return coin;
}

/** A guard's arming time, unix seconds: it expires a fixed lifetime later. */
export const armedAt = (g: Guard) => Number(g.expiresAt) - GUARD_LIFETIME_SECS;

/** Seconds from arming to the dump, between `min` and `max`, fixed by the guard. */
export function delayFor(mint: string, guard: string, min: number, max: number): number {
  const h = createHash('sha256').update(`${mint}:${guard}`).digest();
  return min + (h.readUInt32LE(0) % (max - min + 1));
}

/** Quote to put in for `out` tokens from a pool, with the 0.25% fee and some room. */
export function quoteFor(base: bigint, quote: bigint, out: bigint): bigint {
  if (out >= base) throw new Error('The pool does not hold that many');
  const exact = (quote * out + (base - out - 1n)) / (base - out);
  return (exact * 10_100n) / 10_000n + 1n;
}

export type Stage = 'start' | 'rest';

/** The chain work, replaced in tests. */
export type MarketOps = {
  sell(coin: MarketCoin, stage: Stage): Promise<string[]>;
  recover(coin: MarketCoin): Promise<string[]>;
};

type Phase = { kind: 'idle'; since: number } | { kind: 'dumped'; at: number };

export type MarketOptions = {
  /** Seconds from arming to the dump. */
  minDelayS: number;
  maxDelayS: number;
  /** After the dump starts: the rest of it, once the guards sold, at least this long after. */
  restAfterS?: number;
  /** ...and at the latest this long after, sold or not. */
  restByS?: number;
  log?: (line: Record<string, unknown>) => void;
};

export class Market {
  private readonly phase = new Map<string, Phase>();
  private readonly checked = new Set<string>();
  readonly ops: MarketOps;

  constructor(
    private readonly chain: Chain,
    private readonly funder: KeyPairSigner,
    readonly coins: MarketCoin[],
    private readonly o: MarketOptions,
    ops?: MarketOps,
  ) {
    if (coins.length === 0) throw new Error('No market coins');
    this.ops = ops ?? { sell: (c, s) => this.sell(c, s), recover: (c) => this.recover(c) };
  }

  /** The coins with their pool reserves now. */
  async list() {
    const got = await this.chain.many(this.coins.flatMap((c) => [c.baseVault, c.quoteVault]));
    return this.coins.map((c) => ({
      symbol: c.symbol,
      mint: c.mint,
      pool: c.pool,
      quoteMint: c.quoteMint,
      base: (tokenAccount(got.get(c.baseVault))?.amount ?? 0n).toString(),
      quote: (tokenAccount(got.get(c.quoteVault))?.amount ?? 0n).toString(),
    }));
  }

  /** Practice quote to buy with, and SOL for fees, to `owner`. */
  async faucet(owner: Address) {
    const quoteMint = this.coins[0].quoteMint;
    const q = await ataIx(this.funder, owner, quoteMint);
    const balance = (await this.chain.rpc.getBalance(owner, { commitment: 'confirmed' }).send()).value;
    const ixs = [q.ix, mintToIx(quoteMint, q.address, this.funder, FAUCET_QUOTE)];
    if (balance < FAUCET_LAMPORTS) ixs.unshift(transferSol(this.funder, owner, FAUCET_LAMPORTS - balance));
    const signature = await confirm(this.chain, this.funder, ixs);
    return { quoteMint, quoteAccount: q.address, amount: FAUCET_QUOTE.toString(), signature };
  }

  private signer(w: MarketWallet) {
    return createKeyPairSignerFromBytes(Uint8Array.from(w.secret));
  }

  /** `start`: the creator and insiders sell 30%. `rest`: they sell the rest and the early buyers 90%. */
  async sell(coin: MarketCoin, stage: Stage): Promise<string[]> {
    const sellers = coin.wallets.filter((w) => stage === 'rest' || w.role !== 'early');
    const got = await this.chain.many(sellers.map((w) => w.tokenAccount));
    const sigs: string[] = [];
    for (const w of sellers) {
      const bal = tokenAccount(got.get(w.tokenAccount))?.amount ?? 0n;
      const share = stage === 'start' ? 3n : w.role === 'early' ? 9n : 10n;
      const amount = (bal * share) / 10n;
      if (amount === 0n) continue;
      sigs.push(await confirm(this.chain, this.funder, [await swapIx(coin as PracticeCoin, await this.signer(w), w.tokenAccount, w.quoteAccount, amount)]));
    }
    return sigs;
  }

  /** Every wallet below 95% of its share buys back up to it. */
  async recover(coin: MarketCoin): Promise<string[]> {
    const got = await this.chain.many([coin.baseVault, coin.quoteVault, ...coin.wallets.map((w) => w.tokenAccount)]);
    let base = tokenAccount(got.get(coin.baseVault))?.amount ?? 0n;
    let quote = tokenAccount(got.get(coin.quoteVault))?.amount ?? 0n;
    const sigs: string[] = [];
    for (const w of coin.wallets) {
      const target = BigInt(w.target);
      const bal = tokenAccount(got.get(w.tokenAccount))?.amount ?? 0n;
      if (bal * 100n >= target * 95n) continue;
      const need = target - bal;
      const spend = quoteFor(base, quote, need);
      // Two transactions, so each buy shows what it paid, like a real one.
      await confirm(this.chain, this.funder, [mintToIx(coin.quoteMint, w.quoteAccount, this.funder, spend)]);
      sigs.push(await confirm(this.chain, this.funder, [await swapIx(coin as PracticeCoin, await this.signer(w), w.quoteAccount, w.tokenAccount, spend, false)]));
      base -= need;
      quote += spend;
    }
    return sigs;
  }

  /**
   * One pass over the guards: dump a coin whose guard's delay is up, finish
   * a dump once its guards sold, and buy back after it. `now` in unix seconds.
   */
  async step(guards: { address: Address; guard: Guard }[], now: number): Promise<void> {
    const log = this.o.log ?? (() => {});
    for (const coin of this.coins) {
      const mine = guards.filter((g) => g.guard.mint === coin.mint);
      if (!this.checked.has(coin.mint)) {
        // A restart in the middle of a dump left the wallets short.
        this.checked.add(coin.mint);
        if (!mine.some((g) => g.guard.status === STATUS_TRIPPED)) {
          const sigs = await this.ops.recover(coin);
          if (sigs.length) log({ event: 'market_recovered', mint: coin.mint, signatures: sigs });
        }
      }
      const p = this.phase.get(coin.mint) ?? { kind: 'idle', since: 0 };
      if (p.kind === 'idle') {
        const armed = mine.filter((g) => g.guard.status === STATUS_ARMED);
        if (!armed.length) continue;
        const due = Math.min(...armed.map((g) => Math.max(armedAt(g.guard), p.since) + delayFor(coin.mint, g.address, this.o.minDelayS, this.o.maxDelayS)));
        if (now < due) continue;
        const sigs = await this.ops.sell(coin, 'start');
        this.phase.set(coin.mint, { kind: 'dumped', at: now });
        log({ event: 'market_dump', mint: coin.mint, signatures: sigs });
        continue;
      }
      const selling = mine.some((g) => g.guard.status === STATUS_TRIPPED);
      const since = now - p.at;
      if ((since >= (this.o.restAfterS ?? 60) && !selling) || since >= (this.o.restByS ?? 300)) {
        const rest = await this.ops.sell(coin, 'rest');
        const back = await this.ops.recover(coin);
        this.phase.set(coin.mint, { kind: 'idle', since: now });
        log({ event: 'market_rest', mint: coin.mint, signatures: rest, recovered: back.length });
      }
    }
  }
}

/** The market coins of one cluster, from one JSON array (a Fly secret or a file). */
export function parseMarket(json: string, cluster: string): MarketCoin[] {
  const coins = JSON.parse(json) as unknown;
  if (!Array.isArray(coins)) throw new Error('MARKET_COINS is not a JSON array');
  return (coins as MarketCoin[]).filter((c) => c.cluster === cluster).map((c) => ({ ...c, mint: address(c.mint) }));
}
