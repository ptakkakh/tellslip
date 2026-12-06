// Watch-list candidates from mainnet chain data (docs/shadow-log-protocol.md,
// "The default watch list"). CoinGecko supplies only the list of largest
// holders; every first buy and price comes from transactions.
import { type Address, type Signature, address, getBase58Decoder, isOffCurveAddress } from '@solana/kit';
import { ata } from '@tellslip/sdk';

import type { Chain } from '../chain';
import { tokenAccount } from '../chain';
import { TOP_HOLDERS, type Candidate } from './watchlist';

const b58 = getBase58Decoder();
const BURN = new Set(['1nc1nerator11111111111111111111111111111111']);
const MAX_PAGES = 30;

type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } };
type ParsedTx = {
  slot: bigint;
  blockTime: bigint | null;
  meta: { err: unknown; preBalances: bigint[]; postBalances: bigint[]; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } };
};

export type PoolHistory = {
  creator: string;
  firstSlot: bigint;
  firstT: number;
  openingPrice: number;
  truncated: boolean;
  candidates: Candidate[];
};

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await f(items[k]);
      }
    }),
  );
  return out;
}

export class History {
  constructor(private readonly chain: Chain) {}

  /** Signatures for an address, newest first; at most 30 pages. */
  async signatures(a: string, opts: { before?: string; limit?: number; pages?: number } = {}) {
    const all: { signature: string; slot: bigint; blockTime: bigint | null; err: unknown }[] = [];
    let before = opts.before;
    for (let p = 0; p < (opts.pages ?? MAX_PAGES); p++) {
      const page = await this.chain.rpc
        .getSignaturesForAddress(address(a), { limit: opts.limit ?? 1000, before: before as Signature | undefined, commitment: 'confirmed' })
        .send();
      all.push(...page.map((s) => ({ signature: s.signature, slot: s.slot, blockTime: s.blockTime, err: s.err })));
      if (page.length < (opts.limit ?? 1000)) return { list: all, truncated: false };
      before = page[page.length - 1].signature;
    }
    return { list: all, truncated: true };
  }

  async tx(sig: string): Promise<ParsedTx | null> {
    return (await this.chain.rpc
      .getTransaction(sig as Signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
      .send()) as unknown as ParsedTx | null;
  }

  /** Token balance changes of `mint` in a transaction, per token account. */
  static deltas(t: ParsedTx, mint: string) {
    const keys = t.transaction.message.accountKeys.map((k) => k.pubkey);
    const map = new Map<string, { owner: string; delta: bigint }>();
    const add = (b: TokenBalance, sign: bigint) => {
      if (b.mint !== mint) return;
      const k = keys[b.accountIndex];
      const prev = map.get(k) ?? { owner: b.owner ?? '', delta: 0n };
      map.set(k, { owner: b.owner ?? prev.owner, delta: prev.delta + sign * BigInt(b.uiTokenAmount.amount) });
    };
    for (const b of t.meta?.preTokenBalances ?? []) add(b, -1n);
    for (const b of t.meta?.postTokenBalances ?? []) add(b, 1n);
    return map;
  }

  /** Quote the owner spent in a transaction: lamports (wSOL quote) or quote tokens. */
  static spent(t: ParsedTx, owner: string, quoteMint: string, wsol: boolean): bigint {
    let spent = 0n;
    for (const [, d] of History.deltas(t, quoteMint)) if (d.owner === owner) spent -= d.delta;
    if (wsol) {
      const i = t.transaction.message.accountKeys.findIndex((k) => k.pubkey === owner);
      if (i >= 0 && t.meta) spent += t.meta.preBalances[i] - t.meta.postBalances[i];
    }
    return spent;
  }

  async candidates(input: {
    pool: string;
    mint: string;
    quoteMint: string;
    wsol: boolean;
    baseVault: string;
    quoteVault: string;
    tokenProgram: Address;
    topHolders: { owner: string; fromCoinGecko: boolean }[] | null;
  }): Promise<PoolHistory | null> {
    const { mint, quoteMint, wsol } = input;
    const sigs = await this.signatures(input.pool);
    const ok = sigs.list.filter((s) => !s.err);
    const first = ok[ok.length - 1];
    if (!first) return null;
    const creation = await this.tx(first.signature);
    if (!creation?.meta) return null;
    const creator = creation.transaction.message.accountKeys[0].pubkey;
    const firstT = Number(creation.blockTime ?? first.blockTime ?? 0n);
    const vault = (v: string) => {
      const d = History.deltas(creation, v === input.baseVault ? mint : quoteMint);
      for (const [k, x] of d) if (k === v) return x.delta;
      return 0n;
    };
    const base0 = vault(input.baseVault);
    const quote0 = vault(input.quoteVault);
    const openingPrice = base0 > 0n ? Number(quote0) / Number(base0) : 0;

    const found = new Map<string, Candidate>();
    const put = (account: string, owner: string, extra: Partial<Candidate>) => {
      const prev = found.get(account);
      found.set(account, { account, owner, balance: 0n, ...prev, ...extra, insider: prev?.insider ?? extra.insider });
    };

    // The creator, and buyers in the pool's first two slots.
    for (const [acct, d] of History.deltas(creation, mint)) if (d.owner === creator) put(acct, creator, { insider: 'creator' });
    put(await ata(address(creator), address(mint), input.tokenProgram), creator, { insider: 'creator' });
    const early = ok.filter((s) => s.slot <= first.slot + 1n && s.signature !== first.signature);
    for (const t of await pool(early, 4, (s) => this.tx(s.signature))) {
      if (!t?.meta) continue;
      const signer = t.transaction.message.accountKeys[0].pubkey;
      for (const [acct, d] of History.deltas(t, mint)) if (d.owner === signer && d.delta > 0n) put(acct, signer, { insider: 'first_slots' });
    }

    // Wallets that received the token from the creator or the mint authority before the first trade.
    const mintAcct = (await this.chain.many([address(mint)])).get(mint);
    const authority = mintAcct && mintAcct.data.length >= 36 && new DataView(mintAcct.data.buffer, mintAcct.data.byteOffset).getUint32(0, true) === 1
      ? b58.decode(mintAcct.data.subarray(4, 36))
      : null;
    for (const giver of new Set([creator, ...(authority ? [authority] : [])])) {
      const before = await this.signatures(giver, { before: first.signature, limit: 200, pages: 1 });
      for (const t of await pool(before.list.filter((s) => !s.err), 4, (s) => this.tx(s.signature))) {
        if (!t?.meta) continue;
        const d = History.deltas(t, mint);
        if (![...d.values()].some((x) => x.owner === giver && x.delta < 0n)) continue;
        for (const [acct, x] of d) if (x.owner !== giver && x.delta > 0n) put(acct, x.owner, { insider: 'recipient' });
      }
    }

    // The 20 largest holders now, and each one's first buy.
    let holders = input.topHolders;
    if (!holders || holders.length === 0) {
      const largest = await this.chain.rpc.getTokenLargestAccounts(address(mint), { commitment: 'confirmed' }).send();
      const accts = await this.chain.many(largest.value.map((x) => x.address));
      holders = [];
      for (const x of largest.value.slice(0, TOP_HOLDERS)) {
        const a = accts.get(x.address);
        if (a) holders.push({ owner: b58.decode(a.data.subarray(32, 64)), fromCoinGecko: false });
      }
    }
    await pool(holders.slice(0, TOP_HOLDERS), 4, async (h) => {
      const acct = await ata(address(h.owner), address(mint), input.tokenProgram);
      const hist = await this.signatures(acct, { pages: 3 });
      const oldest = hist.list.filter((s) => !s.err).slice(-5).reverse();
      let firstBuySecs: number | undefined;
      let firstBuyPrice: number | undefined;
      for (const s of oldest) {
        const t = await this.tx(s.signature);
        if (!t?.meta) continue;
        const got = History.deltas(t, mint).get(acct)?.delta ?? 0n;
        const paid = History.spent(t, h.owner, quoteMint, wsol);
        if (got > 0n && paid > 0n) {
          firstBuySecs = Number(t.blockTime ?? s.blockTime ?? 0n) - firstT;
          firstBuyPrice = Number(paid) / Number(got);
          break;
        }
      }
      put(acct, h.owner, { topHolder: true, fromCoinGecko: h.fromCoinGecko, firstBuySecs, firstBuyPrice });
    });

    // Balances at the start of the watch, and what is never watched.
    const list = [...found.values()];
    const accounts = await this.chain.many(list.map((c) => address(c.account)));
    for (const c of list) {
      c.balance = tokenAccount(accounts.get(c.account), address(mint))?.amount ?? 0n;
      c.excluded = BURN.has(c.owner) || c.owner === input.pool || (await isOffCurveAddress(address(c.owner)));
    }
    return { creator, firstSlot: first.slot, firstT, openingPrice, truncated: sigs.truncated, candidates: list };
  }
}
