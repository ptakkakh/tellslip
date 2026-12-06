// The instruction builders add the accounts only the caller knows, after the
// named ones, in the order the program reads them.
import { AccountRole, type Address, address, createNoopSigner } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { CLASS_EARLY, CLASS_INSIDER, RAYDIUM_CPMM, TOKEN_PROGRAM } from '../src/constants';
import {
  type Guard,
  type Watch,
  getArmInstructionAsync,
  getExtendInstruction,
  getRevokeAllInstructionAsync,
  getSellInstructionAsync,
  getTripInstructionAsync,
} from '../src/generated';
import { armInstruction, extendInstruction, revokeAllInstruction, sellInstruction, tripInstruction } from '../src/guard';

const a = (s: string) => address(s);
const OWNER = createNoopSigner(a('2KWGQC3n7PxPux4FE42tHvZ5mqFNZCxT68FnuVQTLYMT'));
const KEEPER = createNoopSigner(a('4xjEWqTRZNsrfQSScgGe2fj3tkNSEQxqZ9SBJRsrvVVP'));
const POOL = a('HHKCvAJf3M6rBeU8xbeSZH9jcgx8E3FtYEUzsrX4EoiD');
const WATCH = a('CDVMm4mCpRsn3NnN5E81ZXPhbvqqrnMq3DnMJC1K6C21');
const GUARD = a('3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x');
const W1 = a('6k6cRAkavP6gpidUiUJBSJ5VoycaPaBMXY2ecYDeHg2H');
const W2 = a('JeakKA2LpqtR6XhzsyWJ2DtacfAgzNNSmknJzLLcdXY');
const MINT = a('5jtbhoRGkN21Qjys3WT5GRJXLz6RExkbZ7UDAZJ7iCJw');
const QUOTE = a('ATikWvMjicDEBMfU85myYGNXNFm8XDArRQefyUcbGZsT');
const LP = a('aYTVVMNvVUZLxFDTko9vayHEBKsp22eBWx96SLKhJLx');
const watched = [
  { account: W1, class: CLASS_INSIDER },
  { account: W2, class: CLASS_EARLY },
];
const ro = (address: Address) => ({ address, role: AccountRole.READONLY });
const rw = (address: Address) => ({ address, role: AccountRole.WRITABLE });

const watch = { pool: POOL, baseMint: MINT, quoteMint: QUOTE, baseVault: W1, quoteVault: W2 } as unknown as Watch;
const guard = {
  owner: OWNER.address,
  pool: POOL,
  ownerTokenAccount: W1,
  ownerQuoteAccount: W2,
  watched: watched.map((w) => ({ account: w.account })),
} as unknown as Guard;

describe('guard instructions', () => {
  it('arm: the generated accounts, then each watched account read-only, classes in order', async () => {
    const ix = await armInstruction({
      owner: OWNER,
      watchAddress: WATCH,
      watch,
      lpMint: LP,
      ownerTokenAccount: W1,
      amount: 5n,
      watched,
      tokenProgram: TOKEN_PROGRAM,
      quoteTokenProgram: TOKEN_PROGRAM,
    });
    const base = await getArmInstructionAsync({
      owner: OWNER,
      watch: WATCH,
      poolState: POOL,
      lpMint: LP,
      mint: MINT,
      ownerTokenAccount: W1,
      quoteMint: QUOTE,
      baseVault: W1,
      quoteVault: W2,
      tokenProgram: TOKEN_PROGRAM,
      quoteTokenProgram: TOKEN_PROGRAM,
      amount: 5n,
      classes: Uint8Array.from([CLASS_INSIDER, CLASS_EARLY]),
    });
    expect(ix.data).toEqual(base.data);
    expect(ix.accounts).toEqual([...base.accounts, ro(W1), ro(W2)]);
  });

  it('trip: the guard\'s watched accounts after the named ones', async () => {
    const ix = await tripInstruction({ guardAddress: GUARD, guard });
    const base = await getTripInstructionAsync({ guard: GUARD, poolState: POOL });
    expect(ix.accounts).toEqual([...base.accounts, ro(W1), ro(W2)]);
  });

  it('sell: watched accounts first, then the pool program\'s accounts', async () => {
    const dexAccounts = [rw(POOL), ro(LP)];
    const ix = await sellInstruction({ seller: KEEPER, guardAddress: GUARD, guard, watchAddress: WATCH, dexProgram: RAYDIUM_CPMM.devnet, dexAccounts });
    const base = await getSellInstructionAsync({
      seller: KEEPER,
      guard: GUARD,
      owner: OWNER.address,
      watch: WATCH,
      ownerTokenAccount: W1,
      ownerQuoteAccount: W2,
      poolState: POOL,
      dexProgram: RAYDIUM_CPMM.devnet,
    });
    expect(ix.accounts).toEqual([...base.accounts, ro(W1), ro(W2), ...dexAccounts]);
  });

  it('extend: the new watch list read-only, classes in order', () => {
    const ix = extendInstruction({ owner: OWNER, guardAddress: GUARD, guard, watched: [watched[1]] });
    const base = getExtendInstruction({ owner: OWNER, guard: GUARD, poolState: POOL, classes: Uint8Array.from([CLASS_EARLY]) });
    expect(ix.data).toEqual(base.data);
    expect(ix.accounts).toEqual([...base.accounts, ro(W2)]);
  });

  it('revoke_all: a writable pair of guard and token account per guard', async () => {
    const ix = await revokeAllInstruction({
      owner: OWNER,
      guards: [
        { guardAddress: GUARD, tokenAccount: W1 },
        { guardAddress: WATCH, tokenAccount: W2 },
      ],
    });
    const base = await getRevokeAllInstructionAsync({ owner: OWNER });
    expect(ix.accounts).toEqual([...base.accounts, rw(GUARD), rw(W1), rw(WATCH), rw(W2)]);
    const none = await revokeAllInstruction({ owner: OWNER, guards: [] });
    expect(none.accounts).toEqual(base.accounts);
  });
});
