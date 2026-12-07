// Practice coins hold no mint authority: arming refuses a mint that can still
// mint. Leases and top-ups draw on the payer's stock, and a coin made before
// that rule is sealed on its next lease.
import { type Address, generateKeyPairSigner, getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from '@solana/kit';
import { CLASS_EARLY, CLASS_INSIDER, TOKEN_PROGRAM, ata } from '@tellslip/sdk';
import { describe, expect, it } from 'vitest';

import { LEASE_AMOUNT, Practice } from '../src/lease';
import { type PracticeCoin, SUPPLY, canMint, revokeMintIx, transferIx } from '../src/practice';
import { FakeChain } from './fake-chain';

const K = 1_000_000n;
const le64 = (n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return [...b];
};

/** The token-program instructions of a sent transaction: tag, accounts, amount. */
function tokenIxs(wire: string) {
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
  const m = getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as {
    staticAccounts: string[];
    instructions: { programAddressIndex: number; accountIndices?: number[]; data?: Uint8Array }[];
  };
  return m.instructions
    .filter((i) => m.staticAccounts[i.programAddressIndex] === TOKEN_PROGRAM)
    .map((i) => ({ accounts: (i.accountIndices ?? []).map((a) => m.staticAccounts[a]), data: [...(i.data ?? [])] }));
}

/** A FakeChain that also sends and confirms transactions and reports balances. */
function sending() {
  const f = new FakeChain();
  const sent: string[] = [];
  const balances: [string, unknown][] = [];
  Object.assign(f.rpc, {
    getLatestBlockhash: () => ({ send: async () => ({ value: { blockhash: 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W', lastValidBlockHeight: 9n } }) }),
    sendTransaction: (wire: string) => ({ send: async () => (sent.push(wire), 'x') }),
    getSignatureStatuses: () => ({ send: async () => ({ value: [{ err: null, confirmationStatus: 'confirmed' }] }) }),
    getBalance: (a: string, o: unknown) => ({ send: async () => (balances.push([a, o]), { value: 1_000_000_000n }) }),
  });
  return { f, sent, balances };
}

async function coin(): Promise<PracticeCoin> {
  const a = async () => (await generateKeyPairSigner()).address;
  const wallet = async (cls: number) => ({ secret: [], address: await a(), tokenAccount: await a(), quoteAccount: await a(), class: cls });
  return {
    cluster: 'localnet',
    mint: await a(),
    quoteMint: await a(),
    pool: await a(),
    lpMint: await a(),
    baseVault: await a(),
    quoteVault: await a(),
    observation: await a(),
    wallets: [await wallet(CLASS_INSIDER), await wallet(CLASS_EARLY)],
  };
}

/** A mint account with `supply`, minted by `authority` or by nobody. */
function putMint(f: FakeChain, mint: Address, authority: Address | null, supply: bigint) {
  f.mint(mint, authority);
  new DataView(f.accounts.get(mint)!.data.buffer).setBigUint64(36, supply, true);
}

describe('token instructions', () => {
  it('encode a transfer and a revoked mint authority', async () => {
    const [from, to, owner, mint] = await Promise.all([1, 2, 3, 4].map(() => generateKeyPairSigner()));
    const t = transferIx(from.address, to.address, owner, 0x0102n);
    expect(t.programAddress).toBe(TOKEN_PROGRAM);
    expect(t.accounts!.map((x) => [x.address, x.role])).toEqual([[from.address, 1], [to.address, 1], [owner.address, 2]]);
    expect([...t.data!]).toEqual([3, 2, 1, 0, 0, 0, 0, 0, 0]);
    const r = revokeMintIx(mint.address, owner);
    expect(r.programAddress).toBe(TOKEN_PROGRAM);
    expect(r.accounts!.map((x) => [x.address, x.role])).toEqual([[mint.address, 1], [owner.address, 2]]);
    expect([...r.data!]).toEqual([6, 0, 0]);
  });

  it('read whether a mint can still mint', async () => {
    const f = new FakeChain();
    const m = (await generateKeyPairSigner()).address;
    f.mint(m, null);
    expect(canMint(f.accounts.get(m)!.data)).toBe(false);
    f.mint(m, m);
    const data = f.accounts.get(m)!.data;
    expect(canMint(data)).toBe(true);
    expect(canMint(data.subarray(0, 81))).toBe(false);
    // Read at the view's own offset, not the buffer's start.
    const shifted = new Uint8Array(90);
    shifted.set(data, 8);
    expect(canMint(shifted.subarray(8))).toBe(true);
    expect(canMint(new Uint8Array(90).subarray(8))).toBe(false);
  });
});

describe('Practice.lease', () => {
  it('seals a coin that can still mint, then tops up and lends from the stock', async () => {
    const { f, sent } = sending();
    const payer = await generateKeyPairSigner();
    const c = await coin();
    const supply = 120_000_000n * K;
    putMint(f, c.mint, payer.address, supply);
    f.token(c.quoteVault, c.quoteMint, c.pool, 100_000_000_000n);
    f.token(c.wallets[0].tokenAccount, c.mint, c.wallets[0].address, 2_000_000n * K);
    f.token(c.wallets[1].tokenAccount, c.mint, c.wallets[1].address, 1_000_000n * K);
    const owner = (await generateKeyPairSigner()).address;

    const lease = await new Practice(f.asChain(), payer, [c], 'localnet').lease(owner);
    expect(lease).toMatchObject({ mint: c.mint, amount: LEASE_AMOUNT.toString(), ownerTokenAccount: await ata(owner, c.mint) });

    const stock = await ata(payer.address, c.mint);
    expect(sent).toHaveLength(2);
    // Seal: the rest of the supply to the stock, then nobody can mint; the
    // insider short by 3M is topped up from the stock, the full early buyer is not.
    expect(tokenIxs(sent[0])).toEqual([
      { accounts: [c.mint, stock, payer.address], data: [7, ...le64(SUPPLY - supply)] },
      { accounts: [c.mint, payer.address], data: [6, 0, 0] },
      { accounts: [stock, c.wallets[0].tokenAccount, payer.address], data: [3, ...le64(3_000_000n * K)] },
    ]);
    expect(tokenIxs(sent[1])).toEqual([{ accounts: [stock, lease.ownerTokenAccount, payer.address], data: [3, ...le64(LEASE_AMOUNT)] }]);
  });

  it('seals a coin whose wallets need nothing, and tops up a wallet with no account yet', async () => {
    const { f, sent } = sending();
    const payer = await generateKeyPairSigner();
    const c = await coin();
    putMint(f, c.mint, payer.address, SUPPLY / 2n);
    f.token(c.quoteVault, c.quoteMint, c.pool, 100_000_000_000n);
    f.token(c.wallets[0].tokenAccount, c.mint, c.wallets[0].address, 5_000_000n * K);
    f.token(c.wallets[1].tokenAccount, c.mint, c.wallets[1].address, 1_000_000n * K);
    const practice = new Practice(f.asChain(), payer, [c], 'localnet');
    await practice.lease((await generateKeyPairSigner()).address);
    expect(tokenIxs(sent[0]).map((i) => i.data[0])).toEqual([7, 6]);

    putMint(f, c.mint, null, SUPPLY);
    f.accounts.delete(c.wallets[1].tokenAccount);
    sent.length = 0;
    await practice.lease((await generateKeyPairSigner()).address);
    expect(tokenIxs(sent[0])).toEqual([{ accounts: [await ata(payer.address, c.mint), c.wallets[1].tokenAccount, payer.address], data: [3, ...le64(1_000_000n * K)] }]);
  });

  it('takes the coins in turn and reads the balance at confirmed', async () => {
    const { f, balances } = sending();
    const payer = await generateKeyPairSigner();
    const coins = [await coin(), await coin()];
    for (const c of coins) {
      putMint(f, c.mint, null, SUPPLY);
      f.token(c.quoteVault, c.quoteMint, c.pool, 100_000_000_000n);
    }
    const practice = new Practice(f.asChain(), payer, coins, 'localnet');
    const owner = (await generateKeyPairSigner()).address;
    const mints = [];
    for (let i = 0; i < 3; i++) mints.push((await practice.lease(owner)).mint);
    expect(mints).toEqual([coins[0].mint, coins[1].mint, coins[0].mint]);
    expect(balances[0]).toEqual([owner, { commitment: 'confirmed' }]);
  });

  it('sends nothing before the lease when the coin is sealed and topped up', async () => {
    const { f, sent } = sending();
    const payer = await generateKeyPairSigner();
    const c = await coin();
    putMint(f, c.mint, null, SUPPLY);
    f.token(c.quoteVault, c.quoteMint, c.pool, 100_000_000_000n);
    f.token(c.wallets[0].tokenAccount, c.mint, c.wallets[0].address, 5_000_000n * K);
    f.token(c.wallets[1].tokenAccount, c.mint, c.wallets[1].address, 1_000_000n * K);
    await new Practice(f.asChain(), payer, [c], 'localnet').lease((await generateKeyPairSigner()).address);
    expect(sent).toHaveLength(1);
    expect(tokenIxs(sent[0]).map((i) => i.data[0])).toEqual([3]);
  });
});
