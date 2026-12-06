// An in-memory stand-in for Chain: accounts, signatures and transactions the
// test writes, served through the same calls the keeper makes.
import { type Address, getAddressEncoder } from '@solana/kit';

import type { Account, Chain } from '../src/chain';

const enc = getAddressEncoder();

export type Sig = { signature: string; slot: bigint; blockTime: bigint | null; err: unknown };

export class FakeChain {
  url = 'http://fake';
  program = '3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x' as Address;
  accounts = new Map<string, Account>();
  sigs = new Map<string, Sig[]>();
  txs = new Map<string, unknown>();
  largest = new Map<string, Address[]>();
  calls: { method: string; args: unknown[] }[] = [];
  currentSlot = 1000n;

  async slot() {
    return this.currentSlot;
  }

  private call<T>(method: string, args: unknown[], f: () => T) {
    this.calls.push({ method, args });
    return { send: async () => f() };
  }

  rpc = {
    getSignaturesForAddress: (a: string, o: { limit?: number; before?: string }) =>
      this.call('getSignaturesForAddress', [a, o], () => {
        const all = this.sigs.get(a) ?? [];
        const from = o.before ? all.findIndex((s) => s.signature === o.before) + 1 : 0;
        return all.slice(from, from + (o.limit ?? 1000));
      }),
    getTransaction: (sig: string) => this.call('getTransaction', [sig], () => this.txs.get(sig) ?? null),
    getTokenLargestAccounts: (mint: string) => this.call('getTokenLargestAccounts', [mint], () => ({ value: (this.largest.get(mint) ?? []).map((address) => ({ address })) })),
  };

  async many(addresses: Address[]): Promise<Map<string, Account>> {
    const out = new Map<string, Account>();
    for (const a of addresses) {
      const acc = this.accounts.get(a);
      if (acc) out.set(a, acc);
    }
    return out;
  }

  asChain(): Chain {
    return this as unknown as Chain;
  }

  /** An initialized SPL token account. */
  token(address: Address, mint: Address, owner: Address, amount: bigint) {
    const d = new Uint8Array(165);
    d.set(enc.encode(mint), 0);
    d.set(enc.encode(owner), 32);
    new DataView(d.buffer).setBigUint64(64, amount, true);
    d[108] = 1;
    this.accounts.set(address, { address, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' as Address, data: d, lamports: 2_039_280n });
  }

  /** A mint with or without a mint authority. */
  mint(address: Address, authority: Address | null) {
    const d = new Uint8Array(82);
    if (authority) {
      new DataView(d.buffer).setUint32(0, 1, true);
      d.set(enc.encode(authority), 4);
    }
    this.accounts.set(address, { address, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' as Address, data: d, lamports: 1_461_600n });
  }
}

type Balance = { account: string; owner: string; mint: string; amount: bigint };

/** A parsed transaction with token balances before and after. */
export function parsedTx(o: {
  slot: bigint;
  blockTime?: bigint | null;
  signer: string;
  keys?: string[];
  pre?: Balance[];
  post?: Balance[];
  lamports?: { pre: bigint[]; post: bigint[] };
  err?: unknown;
  noMeta?: boolean;
}) {
  const keys = [o.signer, ...(o.keys ?? [])];
  for (const b of [...(o.pre ?? []), ...(o.post ?? [])]) if (!keys.includes(b.account)) keys.push(b.account);
  const bal = (b: Balance) => ({ accountIndex: keys.indexOf(b.account), mint: b.mint, owner: b.owner, uiTokenAmount: { amount: b.amount.toString() } });
  return {
    slot: o.slot,
    blockTime: o.blockTime === undefined ? 1_765_000_000n + o.slot : o.blockTime,
    meta: o.noMeta
      ? null
      : {
          err: o.err ?? null,
          preBalances: o.lamports?.pre ?? keys.map(() => 0n),
          postBalances: o.lamports?.post ?? keys.map(() => 0n),
          preTokenBalances: (o.pre ?? []).map(bal),
          postTokenBalances: (o.post ?? []).map(bal),
        },
    transaction: { message: { accountKeys: keys.map((pubkey, i) => ({ pubkey, signer: i === 0 })) } },
  };
}
