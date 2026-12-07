// Practice on devnet: lend a practice coin to a session key, then dump it on
// request so the keeper trips and sells the guard the app armed. Coins are
// reused: a lease tops the insiders back up and buys the pool back to its
// opening price, because a new pool costs 0.15 SOL on devnet. Tokens come from
// the payer's stock: a practice coin cannot be minted, or arming refuses it.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { type Address, type KeyPairSigner, address, createKeyPairSignerFromBytes } from '@solana/kit';
import { CLASS_INSIDER, ata, findWatchPda } from '@tellslip/sdk';

import { type Chain, tokenAccount } from './chain';
import { type PracticeCoin, SUPPLY, ataIx, canMint, confirm, mintToIx, revokeMintIx, swapIx, transferIx, transferSol } from './practice';

const K = 1_000_000n;
/** Tokens lent per practice guard: 100,000, about 0.1 of the practice quote. */
export const LEASE_AMOUNT = 100_000n * K;
const INSIDER_BALANCE = 5_000_000n * K;
const EARLY_BALANCE = 1_000_000n * K;
const OPENING_QUOTE = 100_000_000_000n;
/** SOL a session key needs for the arm fee and the guard's rent, refunded on close. */
const SESSION_LAMPORTS = 20_000_000n;

export type Lease = {
  cluster: 'devnet' | 'localnet';
  mint: Address;
  quoteMint: Address;
  pool: Address;
  watch: Address;
  lpMint: Address;
  ownerTokenAccount: Address;
  ownerQuoteAccount: Address;
  amount: string;
  watched: { account: Address; class: number }[];
};

/** The practice coins saved in `dir` for one cluster; a coin made on another does not exist here. */
export function loadCoins(dir: string, cluster: 'devnet' | 'localnet'): PracticeCoin[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as PracticeCoin)
    .filter((c) => c.cluster === cluster);
}

/** The same from one JSON array, for hosts without a coins folder (a Fly secret). */
export function parseCoins(json: string, cluster: 'devnet' | 'localnet'): PracticeCoin[] {
  const coins = JSON.parse(json) as unknown;
  if (!Array.isArray(coins)) throw new Error('PRACTICE_COINS is not a JSON array');
  return (coins as PracticeCoin[]).filter((c) => c.cluster === cluster);
}

/** A mint's supply, at bytes 36..44. */
const supplyOf = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset + 36, 8).getBigUint64(0, true);

export class Practice {
  private next = 0;
  constructor(
    private readonly chain: Chain,
    private readonly payer: KeyPairSigner,
    private readonly coins: PracticeCoin[],
    private readonly cluster: 'devnet' | 'localnet',
  ) {
    if (coins.length === 0) throw new Error('No practice coins');
  }

  private signer(secret: number[]) {
    return createKeyPairSignerFromBytes(Uint8Array.from(secret));
  }

  /**
   * Every watched wallet back to its starting balance and the pool back to its
   * opening quote reserve. A coin made before mints were checked is sealed
   * first: the rest of its supply goes to the payer and the mint authority is
   * revoked.
   */
  private async reset(coin: PracticeCoin) {
    const pb = await ataIx(this.payer, this.payer.address, coin.mint);
    const accounts = await this.chain.many([coin.mint, coin.quoteVault, ...coin.wallets.map((w) => w.tokenAccount)]);
    const mint = accounts.get(coin.mint);
    const seal = mint && canMint(mint.data) ? [pb.ix, mintToIx(coin.mint, pb.address, this.payer, SUPPLY - supplyOf(mint.data)), revokeMintIx(coin.mint, this.payer)] : [];
    const ixs = coin.wallets
      .map((w) => ({ w, bal: tokenAccount(accounts.get(w.tokenAccount))?.amount ?? 0n, want: w.class === CLASS_INSIDER ? INSIDER_BALANCE : EARLY_BALANCE }))
      .filter((x) => x.bal < x.want)
      .map((x) => transferIx(pb.address, x.w.tokenAccount, this.payer, x.want - x.bal));
    if (seal.length || ixs.length) await confirm(this.chain, this.payer, [...seal, ...ixs]);

    const quote = tokenAccount(accounts.get(coin.quoteVault))?.amount ?? 0n;
    if (quote < OPENING_QUOTE) {
      // The payer is the practice quote's mint authority: mint and buy back,
      // which also returns the sold tokens to the payer's stock.
      const pq = await ataIx(this.payer, this.payer.address, coin.quoteMint);
      const need = ((OPENING_QUOTE - quote) * 10_025n) / 10_000n;
      await confirm(this.chain, this.payer, [
        pq.ix,
        pb.ix,
        mintToIx(coin.quoteMint, pq.address, this.payer, need),
        await swapIx(coin, this.payer, pq.address, pb.address, need, false),
      ]);
    }
  }

  async lease(owner: Address): Promise<Lease> {
    const coin = this.coins[this.next++ % this.coins.length];
    await this.reset(coin);
    const ot = await ataIx(this.payer, owner, coin.mint);
    const oq = await ataIx(this.payer, owner, coin.quoteMint);
    const balance = await this.chain.rpc.getBalance(owner, { commitment: 'confirmed' }).send();
    const stock = await ata(this.payer.address, coin.mint);
    const ixs = [ot.ix, oq.ix, transferIx(stock, ot.address, this.payer, LEASE_AMOUNT)];
    if (balance.value < SESSION_LAMPORTS) ixs.unshift(transferSol(this.payer, owner, SESSION_LAMPORTS - balance.value));
    await confirm(this.chain, this.payer, ixs);
    const [watch] = await findWatchPda({ poolState: coin.pool }, { programAddress: this.chain.program });
    return {
      cluster: this.cluster,
      mint: coin.mint,
      quoteMint: coin.quoteMint,
      pool: coin.pool,
      watch,
      lpMint: coin.lpMint,
      ownerTokenAccount: ot.address,
      ownerQuoteAccount: oq.address,
      amount: LEASE_AMOUNT.toString(),
      watched: coin.wallets.map((w) => ({ account: w.tokenAccount, class: w.class })),
    };
  }

  /**
   * `start`: the insiders each sell 30%, enough to trip the guard. `rest`, sent
   * after the guard sold: the insiders sell what is left and the early buyers
   * 90%, so the receipt can show what holding would have cost.
   */
  async dump(mint: string, stage: 'start' | 'rest' = 'start'): Promise<string[]> {
    const coin = this.coins.find((c) => c.mint === address(mint));
    if (!coin) throw new Error('Not a practice coin');
    const sellers = stage === 'start' ? coin.wallets.filter((w) => w.class === CLASS_INSIDER) : coin.wallets;
    const accounts = await this.chain.many(sellers.map((w) => w.tokenAccount));
    const sigs: string[] = [];
    for (const w of sellers) {
      const bal = tokenAccount(accounts.get(w.tokenAccount))?.amount ?? 0n;
      const share = stage === 'start' ? 3n : w.class === CLASS_INSIDER ? 10n : 9n;
      const amount = (bal * share) / 10n;
      if (amount === 0n) continue;
      const signer = await this.signer(w.secret);
      sigs.push(await confirm(this.chain, this.payer, [await swapIx(coin, signer, w.tokenAccount, w.quoteAccount, amount)]));
    }
    return sigs;
  }
}
