// Instructions with their remaining accounts filled in. The generated
// builders in ./generated know the named accounts; the program also reads the
// watched token accounts, the pool program's sell accounts, and pairs of
// guard and token account for `revoke_all`, which only the caller knows.
import {
  type AccountMeta,
  AccountRole,
  type Address,
  type Instruction,
  type TransactionSigner,
} from '@solana/kit';

import {
  type Guard,
  type Watch,
  getArmInstructionAsync,
  getExtendInstruction,
  getRevokeAllInstructionAsync,
  getSellInstructionAsync,
  getTripInstructionAsync,
} from './generated';

export type WatchedInput = { account: Address; class: number };

const ro = (address: Address): AccountMeta => ({ address, role: AccountRole.READONLY });
const rw = (address: Address): AccountMeta => ({ address, role: AccountRole.WRITABLE });

function withRemaining<T extends Instruction>(ix: T, extra: AccountMeta[]): T {
  return { ...ix, accounts: [...(ix.accounts ?? []), ...extra] };
}

export async function armInstruction(input: {
  owner: TransactionSigner;
  watchAddress: Address;
  watch: Watch;
  lpMint: Address;
  ownerTokenAccount: Address;
  amount: bigint;
  watched: WatchedInput[];
  tokenProgram: Address;
  quoteTokenProgram: Address;
}) {
  const ix = await getArmInstructionAsync({
    owner: input.owner,
    watch: input.watchAddress,
    poolState: input.watch.pool,
    lpMint: input.lpMint,
    mint: input.watch.baseMint,
    ownerTokenAccount: input.ownerTokenAccount,
    quoteMint: input.watch.quoteMint,
    baseVault: input.watch.baseVault,
    quoteVault: input.watch.quoteVault,
    tokenProgram: input.tokenProgram,
    quoteTokenProgram: input.quoteTokenProgram,
    amount: input.amount,
    classes: Uint8Array.from(input.watched.map((w) => w.class)),
  });
  return withRemaining(ix, input.watched.map((w) => ro(w.account)));
}

export async function tripInstruction(input: { guardAddress: Address; guard: Guard }) {
  const ix = await getTripInstructionAsync({ guard: input.guardAddress, poolState: input.guard.pool });
  return withRemaining(ix, input.guard.watched.map((w) => ro(w.account)));
}

/** `dexAccounts` from `cpmmSellAccounts` or `pumpswapSellAccounts`. */
export async function sellInstruction(input: {
  seller: TransactionSigner;
  guardAddress: Address;
  guard: Guard;
  watchAddress: Address;
  dexProgram: Address;
  dexAccounts: AccountMeta[];
}) {
  const ix = await getSellInstructionAsync({
    seller: input.seller,
    guard: input.guardAddress,
    owner: input.guard.owner,
    watch: input.watchAddress,
    ownerTokenAccount: input.guard.ownerTokenAccount,
    ownerQuoteAccount: input.guard.ownerQuoteAccount,
    poolState: input.guard.pool,
    dexProgram: input.dexProgram,
  });
  return withRemaining(ix, [...input.guard.watched.map((w) => ro(w.account)), ...input.dexAccounts]);
}

export function extendInstruction(input: {
  owner: TransactionSigner;
  guardAddress: Address;
  guard: Guard;
  watched: WatchedInput[];
}) {
  const ix = getExtendInstruction({
    owner: input.owner,
    guard: input.guardAddress,
    poolState: input.guard.pool,
    classes: Uint8Array.from(input.watched.map((w) => w.class)),
  });
  return withRemaining(ix, input.watched.map((w) => ro(w.account)));
}

/** Closes every listed guard and revokes its approval, in one instruction. */
export async function revokeAllInstruction(input: {
  owner: TransactionSigner;
  guards: { guardAddress: Address; tokenAccount: Address }[];
}) {
  const ix = await getRevokeAllInstructionAsync({ owner: input.owner });
  return withRemaining(ix, input.guards.flatMap((g) => [rw(g.guardAddress), rw(g.tokenAccount)]));
}
