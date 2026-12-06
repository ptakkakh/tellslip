// The shadow log recorder (docs/shadow-log-protocol.md, v1). Finds new pools,
// builds each one's default watch list 15 minutes after its first trade, and
// records on-chain samples until the end of the run. Trips are computed
// afterwards from the samples (summary), so the record holds facts only.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Address, address } from '@solana/kit';
import { DEX_RAYDIUM_CPMM, PUMPSWAP, RAYDIUM_CPMM, USDC, WSOL, readPool } from '@tellslip/sdk';

import { type Chain, tokenAccount } from '../chain';
import { History } from './history';
import { type Watched, selectWatchList } from './watchlist';

/** The commit that froze rule v1 (0da54e2) and the end of the run. */
export const RUN_FROM = Date.parse('2026-12-06T15:01:04Z');
export const RUN_UNTIL = Date.parse('2026-12-15T20:00:00Z');
export const WATCH_DELAY_SECS = 15 * 60;
export const MIN_RESERVE_USD = 20_000;
/** The beta's largest guard, used as the sale size when replaying. */
export const SALE_QUOTE = { [WSOL]: 2_000_000_000n, [USDC.mainnet]: 300_000_000n } as Record<string, bigint>;
const RECORDER_INSTALL = '7e1a0c3e-5b2d-4f6a-9c8e-1d2f3a4b5c6d';

export type PoolEntry = { pool: string; mint: string; quoteMint: string; createdAt: number; status: 'pending' | 'active' | 'skipped'; reason?: string };
export type TrialRecord = {
  pool: string;
  mint: string;
  quoteMint: string;
  kind: number;
  startT: number;
  startSlot: string;
  creator: string;
  openingPrice: number;
  truncated: boolean;
  lpBaseline: string;
  amount: string;
  baseVault: string;
  quoteVault: string;
  watched: (Omit<Watched, 'baseline'> & { baseline: string })[];
  topHoldersHash: string | null;
};

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x));

export class Recorder {
  readonly pools = new Map<string, PoolEntry>();
  readonly trials = new Map<string, TrialRecord>();
  private readonly history: History;

  constructor(
    private readonly chain: Chain,
    private readonly dir: string,
    private readonly cg: (path: string) => Promise<unknown>,
    private readonly log: (l: Record<string, unknown>) => void,
  ) {
    this.history = new History(chain);
    mkdirSync(dir, { recursive: true });
    for (const [file, map] of [['pools.json', this.pools], ['trials.json', this.trials]] as const) {
      const p = join(dir, file);
      if (existsSync(p)) for (const x of JSON.parse(readFileSync(p, 'utf8')) as { pool: string }[]) (map as Map<string, unknown>).set(x.pool, x);
    }
  }

  private save() {
    writeFileSync(join(this.dir, 'pools.json'), json([...this.pools.values()]));
    writeFileSync(join(this.dir, 'trials.json'), json([...this.trials.values()]));
  }

  /** New pools from the megafilter, newest first. */
  async discover(now = Date.now()) {
    if (now > RUN_UNTIL) return;
    const res = (await this.cg(
      `onchain/pools/megafilter?networks=solana&dexes=pumpswap,raydium&sort=pool_created_at_desc&reserve_in_usd_min=${MIN_RESERVE_USD}&include=base_token,quote_token&page=1`,
    )) as { data?: { data?: { attributes: { address: string; pool_created_at: string }; relationships: Record<string, { data: { id: string } }> }[] } };
    let added = 0;
    for (const p of res.data?.data ?? []) {
      const createdAt = Date.parse(p.attributes.pool_created_at);
      if (this.pools.has(p.attributes.address) || createdAt < RUN_FROM || createdAt > RUN_UNTIL) continue;
      const id = (k: string) => p.relationships[k]?.data.id.replace(/^solana_/, '') ?? '';
      this.pools.set(p.attributes.address, { pool: p.attributes.address, mint: id('base_token'), quoteMint: id('quote_token'), createdAt, status: 'pending' });
      added++;
    }
    if (added) {
      this.save();
      this.log({ event: 'discovered', added, total: this.pools.size });
    }
  }

  /** Builds the watch list for each pool whose watch is due. */
  async start(now = Date.now()) {
    for (const e of this.pools.values()) {
      if (e.status !== 'pending' || now < e.createdAt + WATCH_DELAY_SECS * 1000) continue;
      try {
        await this.startOne(e);
      } catch (err) {
        e.status = 'skipped';
        e.reason = `error: ${String(err).slice(0, 200)}`;
      }
      this.save();
    }
  }

  private async startOne(e: PoolEntry) {
    const acct = (await this.chain.many([address(e.pool)])).get(e.pool);
    if (!acct || (acct.owner !== PUMPSWAP && acct.owner !== RAYDIUM_CPMM.mainnet)) {
      e.status = 'skipped';
      e.reason = 'not a PumpSwap or Raydium CPMM pool';
      return;
    }
    const view = readPool(acct.data);
    const quoteIsA = !view.quoteMustBeB && (view.a.mint === WSOL || view.a.mint === USDC.mainnet);
    const [base, quote] = quoteIsA ? [view.b, view.a] : [view.a, view.b];
    if (quote.mint !== WSOL && quote.mint !== USDC.mainnet) {
      e.status = 'skipped';
      e.reason = 'quote is not wSOL or USDC';
      return;
    }
    const mintAcct = (await this.chain.many([base.mint])).get(base.mint);
    let topHolders: { owner: string; fromCoinGecko: boolean }[] | null = null;
    let topHoldersHash: string | null = null;
    try {
      const th = (await this.cg(`onchain/networks/solana/tokens/${base.mint}/top_holders?holders=20`)) as { data?: unknown };
      topHoldersHash = createHash('sha256').update(json(th.data)).digest('hex');
      const holders = (th.data as { data?: { attributes?: { holders?: { address: string }[] } } })?.data?.attributes?.holders ?? [];
      topHolders = holders.map((h) => ({ owner: h.address, fromCoinGecko: true }));
    } catch {
      // No answer from CoinGecko: the largest accounts on chain instead.
    }
    const h = await this.history.candidates({
      pool: e.pool,
      mint: base.mint,
      quoteMint: quote.mint,
      wsol: quote.mint === WSOL,
      baseVault: base.vault,
      quoteVault: quote.vault,
      tokenProgram: (mintAcct?.owner ?? '') as Address,
      topHolders,
    });
    if (!h) {
      e.status = 'skipped';
      e.reason = 'no history';
      return;
    }
    const watched = selectWatchList(h.candidates, h.openingPrice);
    const vaults = await this.chain.many([base.vault, quote.vault]);
    const b = (tokenAccount(vaults.get(base.vault))?.amount ?? 0n) + base.adjust;
    const q = (tokenAccount(vaults.get(quote.vault))?.amount ?? 0n) + quote.adjust;
    const sale = SALE_QUOTE[quote.mint];
    const slot = await this.chain.slot();
    this.trials.set(e.pool, {
      pool: e.pool,
      mint: base.mint,
      quoteMint: quote.mint,
      kind: view.kind,
      startT: Math.floor(Date.now() / 1000),
      startSlot: slot.toString(),
      creator: h.creator,
      openingPrice: h.openingPrice,
      truncated: h.truncated,
      lpBaseline: view.kind === DEX_RAYDIUM_CPMM ? view.lpSupply.toString() : '0',
      amount: (q > 0n ? (sale * b) / q : 0n).toString(),
      baseVault: base.vault,
      quoteVault: quote.vault,
      watched: watched.map((w) => ({ ...w, baseline: w.baseline.toString() })),
      topHoldersHash,
    });
    e.status = 'active';
    this.log({ event: 'watch_started', pool: e.pool, watched: watched.length, truncated: h.truncated });
  }

  /** One sample of every active trial, in batched reads. */
  async sample(now = Date.now()) {
    if (now > RUN_UNTIL || this.trials.size === 0) return;
    const trials = [...this.trials.values()];
    const want = trials.flatMap((t) => [...t.watched.map((w) => w.account), t.baseVault, t.quoteVault, t.pool]);
    const slot = await this.chain.slot();
    const got = await this.chain.many(want.map((a) => address(a)));
    const t = Math.floor(now / 1000);
    const lines = trials.map((tr) => {
      const pool = got.get(tr.pool);
      const view = pool ? readPool(pool.data) : null;
      const quoteIsA = view ? view.a.mint === tr.quoteMint : false;
      const adj = view ? (quoteIsA ? [view.b.adjust, view.a.adjust] : [view.a.adjust, view.b.adjust]) : [0n, 0n];
      return json({
        pool: tr.pool,
        slot,
        t,
        balances: tr.watched.map((w) => tokenAccount(got.get(w.account), address(tr.mint))?.amount ?? 0n),
        base: (tokenAccount(got.get(tr.baseVault))?.amount ?? 0n) + adj[0],
        quote: (tokenAccount(got.get(tr.quoteVault))?.amount ?? 0n) + adj[1],
        lp: view?.lpSupply ?? 0n,
      });
    });
    appendFileSync(join(this.dir, 'samples.jsonl'), lines.join('\n') + '\n');
  }

  static cgClient(base: string): (path: string) => Promise<unknown> {
    return async (path) => {
      const res = await fetch(`${base}/${path}`, { headers: { 'x-install-id': RECORDER_INSTALL } });
      if (!res.ok) throw new Error(`CoinGecko proxy ${res.status}`);
      return res.json();
    };
  }
}
