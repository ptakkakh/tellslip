// The default watch list, as frozen in docs/shadow-log-protocol.md (v1).
// Candidates come from chain data (history.ts); this file only applies the
// rule, so it can be tested on its own.
import { CLASS_EARLY, CLASS_INSIDER, MAX_WATCHED } from '@tellslip/sdk';

export const MAX_INSIDERS = 4;
export const MAX_EARLY = 8;
export const TOP_HOLDERS = 20;
export const EARLY_WINDOW_SECS = 30 * 60;
export const EARLY_MAX_PRICE_MULTIPLE = 2;
export const MIN_WATCHED_FOR_RATES = 2;

export type Candidate = {
  /** Token account watched. */
  account: string;
  /** Wallet that owns it. */
  owner: string;
  balance: bigint;
  /** Why it is an insider: creator, recipient, first_slots. */
  insider?: 'creator' | 'recipient' | 'first_slots';
  /** First buy: seconds after the first trade and price in quote per token. */
  firstBuySecs?: number;
  firstBuyPrice?: number;
  /** In the top 20 holders at the start of the watch. */
  topHolder?: boolean;
  /** The top-holder list came from CoinGecko. */
  fromCoinGecko?: boolean;
  /** A pool, program, burn or exchange address: never watched. */
  excluded?: boolean;
};

export type Watched = { account: string; owner: string; class: number; baseline: bigint; source: string; fromCoinGecko: boolean };

const byBalance = (a: Candidate, b: Candidate) => (a.balance === b.balance ? 0 : a.balance > b.balance ? -1 : 1);

export function selectWatchList(candidates: Candidate[], openingPrice: number): Watched[] {
  const usable = candidates.filter((c) => !c.excluded && c.balance > 0n);
  const seen = new Set<string>();
  const insiders = usable
    .filter((c) => c.insider)
    .sort(byBalance)
    .filter((c) => !seen.has(c.account) && seen.add(c.account))
    .slice(0, MAX_INSIDERS);
  const early = usable
    .filter(
      (c) =>
        c.topHolder &&
        !seen.has(c.account) &&
        c.firstBuySecs !== undefined &&
        c.firstBuySecs <= EARLY_WINDOW_SECS &&
        c.firstBuyPrice !== undefined &&
        c.firstBuyPrice <= openingPrice * EARLY_MAX_PRICE_MULTIPLE,
    )
    .sort(byBalance)
    .slice(0, MAX_EARLY);
  return [
    ...insiders.map((c) => ({ account: c.account, owner: c.owner, class: CLASS_INSIDER, baseline: c.balance, source: c.insider!, fromCoinGecko: false })),
    ...early.map((c) => ({ account: c.account, owner: c.owner, class: CLASS_EARLY, baseline: c.balance, source: 'early_buyer', fromCoinGecko: !!c.fromCoinGecko })),
  ].slice(0, MAX_WATCHED);
}
