// Practice coins: a token with a Raydium CPMM pool against the practice quote
// mint, its LP burned, and watched wallets that can dump on cue. Used on
// localnet by the end-to-end run and on devnet for the app's practice guard.
// Never on mainnet: every key here is a throwaway.
import {
  type Address,
  type Instruction,
  type KeyPairSigner,
  AccountRole,
  address,
  createKeyPairSignerFromBytes,
  appendTransactionMessageInstructions,
  createTransactionMessage,
  generateKeyPairSigner,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from '@solana/kit';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  CLASS_EARLY,
  CLASS_INSIDER,
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM,
  ata,
  getInitWatchInstructionAsync,
  pda,
  seed,
} from '@tellslip/sdk';

import { generateKeyPairSync } from 'node:crypto';

import type { Chain } from './chain';
import { computeLimit } from './send';

export const CPMM_DEVNET = address('DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb');
export const AMM_CONFIG_0 = address('5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy');
export const CREATE_POOL_FEE = address('3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy');
const RENT = address('SysvarRent111111111111111111111111111111111');
const CPMM_INITIALIZE = [175, 175, 109, 31, 13, 152, 155, 237];
const CPMM_SWAP_BASE_INPUT = [143, 190, 90, 218, 196, 30, 51, 222];

const enc = getAddressEncoder();
const le64 = (n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
};
const w = (a: Address) => ({ address: a, role: AccountRole.WRITABLE });
const r = (a: Address) => ({ address: a, role: AccountRole.READONLY });
const ws = (s: KeyPairSigner) => ({ address: s.address, role: AccountRole.WRITABLE_SIGNER, signer: s });
const rs = (s: KeyPairSigner) => ({ address: s.address, role: AccountRole.READONLY_SIGNER, signer: s });

/** A throwaway keypair whose secret can be saved (64 bytes, as solana-keygen writes it). */
export async function newWallet(): Promise<{ signer: KeyPairSigner; secret: number[] }> {
  const k = generateKeyPairSync('ed25519');
  const priv = k.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const secret = [...priv, ...pub];
  return { signer: await createKeyPairSignerFromBytes(Uint8Array.from(secret)), secret };
}

/** Sends and waits for confirmation; throws with the program logs on failure. */
export async function confirm(chain: Chain, payer: KeyPairSigner, ixs: Instruction[], units = 400_000): Promise<string> {
  const { value: blockhash } = await chain.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions([computeLimit(units), ...ixs], m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(signed);
  await chain.rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
  for (let i = 0; i < 60; i++) {
    const { value } = await chain.rpc.getSignatureStatuses([signature]).send();
    const s = value[0];
    if (s?.err) throw new Error(`${signature} failed: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) return signature;
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`${signature} not confirmed in 30 s`);
}

export function transferSol(from: KeyPairSigner, to: Address, lamports: bigint): Instruction {
  return { programAddress: SYSTEM_PROGRAM, accounts: [ws(from), w(to)], data: Uint8Array.of(2, 0, 0, 0, ...le64(lamports)) };
}

export async function createMintIxs(chain: Chain, payer: KeyPairSigner, mint: KeyPairSigner, decimals: number): Promise<Instruction[]> {
  const lamports = await chain.rpc.getMinimumBalanceForRentExemption(82n).send();
  const create: Instruction = {
    programAddress: SYSTEM_PROGRAM,
    accounts: [ws(payer), ws(mint)],
    data: Uint8Array.of(0, 0, 0, 0, ...le64(lamports), ...le64(82n), ...enc.encode(TOKEN_PROGRAM)),
  };
  // InitializeMint2: no freeze authority, which arming requires.
  const init: Instruction = { programAddress: TOKEN_PROGRAM, accounts: [w(mint.address)], data: Uint8Array.of(20, decimals, ...enc.encode(payer.address), 0) };
  return [create, init];
}

export async function ataIx(payer: KeyPairSigner, owner: Address, mint: Address): Promise<{ address: Address; ix: Instruction }> {
  const a = await ata(owner, mint);
  return {
    address: a,
    ix: { programAddress: ASSOCIATED_TOKEN_PROGRAM, accounts: [ws(payer), w(a), r(owner), r(mint), r(SYSTEM_PROGRAM), r(TOKEN_PROGRAM)], data: Uint8Array.of(1) },
  };
}

export const mintToIx = (mint: Address, to: Address, authority: KeyPairSigner, amount: bigint): Instruction => ({
  programAddress: TOKEN_PROGRAM,
  accounts: [w(mint), w(to), rs(authority)],
  data: Uint8Array.of(7, ...le64(amount)),
});

export const transferIx = (from: Address, to: Address, owner: KeyPairSigner, amount: bigint): Instruction => ({
  programAddress: TOKEN_PROGRAM,
  accounts: [w(from), w(to), rs(owner)],
  data: Uint8Array.of(3, ...le64(amount)),
});

/** SetAuthority(MintTokens, None): nobody can mint again, which arming requires. */
export const revokeMintIx = (mint: Address, authority: KeyPairSigner): Instruction => ({
  programAddress: TOKEN_PROGRAM,
  accounts: [w(mint), rs(authority)],
  data: Uint8Array.of(6, 0, 0),
});

/** Whether a mint account (82 bytes or more) can still mint: its COption tag at 0. */
export const canMint = (data: Uint8Array): boolean => data.length >= 82 && data.subarray(0, 4).some((b) => b !== 0);

export const burnIx = (account: Address, mint: Address, owner: KeyPairSigner, amount: bigint): Instruction => ({
  programAddress: TOKEN_PROGRAM,
  accounts: [w(account), w(mint), rs(owner)],
  data: Uint8Array.of(8, ...le64(amount)),
});

export type PracticeWallet = { secret: number[]; address: Address; tokenAccount: Address; quoteAccount: Address; class: number };

export type PracticeCoin = {
  cluster: string;
  mint: Address;
  quoteMint: Address;
  pool: Address;
  lpMint: Address;
  baseVault: Address;
  quoteVault: Address;
  observation: Address;
  wallets: PracticeWallet[];
};

export async function cpmmAddresses(base: Address, quote: Address) {
  const [lo, hi] = Buffer.compare(Buffer.from(enc.encode(base)), Buffer.from(enc.encode(quote))) < 0 ? [base, quote] : [quote, base];
  const pool = await pda(CPMM_DEVNET, ['pool', seed(AMM_CONFIG_0), seed(lo), seed(hi)]);
  return {
    lo,
    hi,
    pool,
    authority: await pda(CPMM_DEVNET, ['vault_and_lp_mint_auth_seed']),
    lpMint: await pda(CPMM_DEVNET, ['pool_lp_mint', seed(pool)]),
    vault: (m: Address) => pda(CPMM_DEVNET, ['pool_vault', seed(pool), seed(m)]),
    observation: await pda(CPMM_DEVNET, ['observation', seed(pool)]),
  };
}

/**
 * Raydium CPMM `initialize`: `creator` opens the pool with `baseIn` of `mint`
 * from `creatorBase` and `quoteIn` from `creatorQuote`; the LP goes to its ATA.
 */
export async function cpmmInitIx(creator: KeyPairSigner, mint: Address, quoteMint: Address, creatorBase: Address, creatorQuote: Address, baseIn: bigint, quoteIn: bigint): Promise<Instruction> {
  const c = await cpmmAddresses(mint, quoteMint);
  const [c0, c1, a0, a1] = c.lo === mint ? [creatorBase, creatorQuote, baseIn, quoteIn] : [creatorQuote, creatorBase, quoteIn, baseIn];
  return {
    programAddress: CPMM_DEVNET,
    accounts: [
      ws(creator), r(AMM_CONFIG_0), r(c.authority), w(c.pool), r(c.lo), r(c.hi), w(c.lpMint), w(c0), w(c1), w(await ata(creator.address, c.lpMint)),
      w(await c.vault(c.lo)), w(await c.vault(c.hi)), w(CREATE_POOL_FEE), w(c.observation),
      r(TOKEN_PROGRAM), r(TOKEN_PROGRAM), r(TOKEN_PROGRAM), r(ASSOCIATED_TOKEN_PROGRAM), r(SYSTEM_PROGRAM), r(RENT),
    ],
    data: Uint8Array.of(...CPMM_INITIALIZE, ...le64(a0), ...le64(a1), ...le64(0n)),
  };
}

/** Every practice coin's supply, 1B tokens of 6 decimals. */
export const SUPPLY = 1_000_000_000n * 1_000_000n;

/** A practice quote mint (9 decimals) whose authority is `payer`. */
export async function createQuoteMint(chain: Chain, payer: KeyPairSigner): Promise<Address> {
  const mint = await generateKeyPairSigner();
  await confirm(chain, payer, await createMintIxs(chain, payer, mint, 9));
  return mint.address;
}

/**
 * A coin of 1B tokens (6 decimals), all minted at once and the mint authority
 * then revoked; 100M of them against `quoteIn` in a CPMM pool whose LP is
 * burned; two insiders with 5M each and four early buyers with 1M each. The
 * rest stays with `payer` as the stock leases draw on. `payer` remains the
 * authority of the practice quote mint.
 */
export async function createCoin(chain: Chain, cluster: string, payer: KeyPairSigner, quoteMint: Address, quoteIn: bigint): Promise<PracticeCoin> {
  const K = 1_000_000n;
  const mint = await generateKeyPairSigner();
  await confirm(chain, payer, await createMintIxs(chain, payer, mint, 6));
  const c = await cpmmAddresses(mint.address, quoteMint);

  const cb = await ataIx(payer, payer.address, mint.address);
  const cq = await ataIx(payer, payer.address, quoteMint);
  const baseIn = 100_000_000n * K;
  await confirm(chain, payer, [
    cb.ix,
    cq.ix,
    mintToIx(mint.address, cb.address, payer, SUPPLY),
    revokeMintIx(mint.address, payer),
    mintToIx(quoteMint, cq.address, payer, quoteIn),
  ]);

  await confirm(chain, payer, [await cpmmInitIx(payer, mint.address, quoteMint, cb.address, cq.address, baseIn, quoteIn)]);
  const creatorLp = await ata(payer.address, c.lpMint);

  const lp = await chain.rpc.getTokenAccountBalance(creatorLp, { commitment: 'confirmed' }).send();
  await confirm(chain, payer, [burnIx(creatorLp, c.lpMint, payer, BigInt(lp.value.amount))]);
  await confirm(chain, payer, [await getInitWatchInstructionAsync({ payer, poolState: c.pool }, { programAddress: chain.program })]);

  const wallets: PracticeWallet[] = [];
  for (const cls of [CLASS_INSIDER, CLASS_INSIDER, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY]) {
    const { signer: kp, secret } = await newWallet();
    const t = await ataIx(payer, kp.address, mint.address);
    const q = await ataIx(payer, kp.address, quoteMint);
    await confirm(chain, payer, [t.ix, q.ix, transferIx(cb.address, t.address, payer, (cls === CLASS_INSIDER ? 5_000_000n : 1_000_000n) * K)]);
    wallets.push({ secret, address: kp.address, tokenAccount: t.address, quoteAccount: q.address, class: cls });
  }
  return {
    cluster,
    mint: mint.address,
    quoteMint,
    pool: c.pool,
    lpMint: c.lpMint,
    baseVault: await c.vault(mint.address),
    quoteVault: await c.vault(quoteMint),
    observation: c.observation,
    wallets,
  };
}

/** `owner` swaps `amountIn` of one side of the coin's pool for the other. */
export async function swapIx(coin: PracticeCoin, owner: KeyPairSigner, from: Address, to: Address, amountIn: bigint, sellBase = true): Promise<Instruction> {
  const [inVault, outVault, inMint, outMint] = sellBase
    ? [coin.baseVault, coin.quoteVault, coin.mint, coin.quoteMint]
    : [coin.quoteVault, coin.baseVault, coin.quoteMint, coin.mint];
  return {
    programAddress: CPMM_DEVNET,
    accounts: [
      rs(owner), r(await pda(CPMM_DEVNET, ['vault_and_lp_mint_auth_seed'])), r(AMM_CONFIG_0), w(coin.pool), w(from), w(to),
      w(inVault), w(outVault), r(TOKEN_PROGRAM), r(TOKEN_PROGRAM), r(inMint), r(outMint), w(coin.observation),
    ],
    data: Uint8Array.of(...CPMM_SWAP_BASE_INPUT, ...le64(amountIn), ...le64(0n)),
  };
}
