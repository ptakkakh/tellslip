// What the guard sheet needs before the owner signs: the gates `arm` checks
// (programs/tellslip/src/token.rs and instructions/arm.rs), so a token the
// program would refuse is shown with its reason instead of failing in the
// wallet; a CPMM swap for buying on devnet; and the sale read back from the
// `Sold` event in a transaction's logs.
import {
  type AccountMeta,
  AccountRole,
  type Address,
  type Instruction,
  getBase64Encoder,
} from '@solana/kit';

import { ASSOCIATED_TOKEN_PROGRAM, BPS, MIN_LP_BURNED_BPS, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './constants';
import { ata, pda } from './dex';
import { type SoldEvent, SOLD_EVENT_DISCRIMINATOR, getSoldEventDecoder } from './generated';
import type { PoolView } from './pools';

/** Token-2022 extensions that cannot stop or skim a sale (token.rs SAFE_EXTENSIONS). */
const SAFE_EXTENSIONS = new Set([3, 18, 19, 20, 21, 22, 23]);
const ACCOUNT_LEN = 165;

/** Why `arm` would refuse this mint, or null when it would take it. */
export function mintRefusal(owner: Address, data: Uint8Array): string | null {
  if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) return 'Not a token program mint';
  if (data.length < 82) return 'This is not a mint';
  if (data.subarray(0, 4).some((b) => b !== 0)) return 'Someone can still mint more of this token';
  if (data.subarray(46, 50).some((b) => b !== 0)) return 'Someone can freeze this token';
  if (owner === TOKEN_PROGRAM || data.length === 82) return null;
  // Token-2022: base mint padded to 165, account type at 165, then TLV.
  if (data[ACCOUNT_LEN] !== 1) return 'This is not a mint';
  for (let i = ACCOUNT_LEN + 1; i + 4 <= data.length; ) {
    const kind = data[i] | (data[i + 1] << 8);
    if (kind === 0) break;
    if (!SAFE_EXTENSIONS.has(kind)) return 'This token has an extension that can stop or skim a sale';
    i += 4 + (data[i + 2] | (data[i + 3] << 8));
  }
  return null;
}

export type LimitsInput = {
  /** Pool reserves as the program prices them. */
  base: bigint;
  quote: bigint;
  /** Config values at the watch's quote index. */
  minPoolQuote: bigint;
  maxGuardQuote: bigint;
  ownerReserveBps: number;
  armedQuote: bigint;
  globalCapQuote: bigint;
  /** The pool's LP supply at creation and the LP mint's supply now. */
  lpSupply: bigint;
  lpMintSupply: bigint;
  swapsEnabled: boolean;
};

/**
 * Largest `a` with amountOut(base, quote, a) <= cap, the integer output as the
 * program computes it; null when every amount fits.
 */
function underQuote(base: bigint, quote: bigint, cap: bigint): bigint | null {
  if (cap + 1n >= quote) return null;
  return ((cap + 1n) * base - 1n) / (quote - cap - 1n);
}

/**
 * The pool gates and the beta limits of `arm`, in its order. On a pass, the
 * largest amount one guard may hold today.
 */
export function guardLimits(i: LimitsInput): { maxAmount: bigint } | { refused: string } {
  if (!i.swapsEnabled) return { refused: 'Swaps are off in this pool' };
  if (i.base === 0n || i.quote < i.minPoolQuote) return { refused: 'This pool is too small to guard' };
  if (i.lpSupply === 0n) return { refused: 'This pool has no LP' };
  const burned = i.lpSupply - i.lpMintSupply;
  if (burned * BPS < i.lpSupply * MIN_LP_BURNED_BPS) return { refused: 'Less than 95% of this pool\'s LP is burned' };
  const room = i.globalCapQuote - i.armedQuote;
  if (room <= 0n) return { refused: 'The beta is full for now' };
  const share = (i.base * BigInt(i.ownerReserveBps)) / BPS;
  const caps = [share, underQuote(i.base, i.quote, i.maxGuardQuote), underQuote(i.base, i.quote, room)];
  const maxAmount = caps.reduce<bigint>((m, c) => (c !== null && c < m ? c : m), share);
  return { maxAmount };
}

const w = (address: Address): AccountMeta => ({ address, role: AccountRole.WRITABLE });
const r = (address: Address): AccountMeta => ({ address, role: AccountRole.READONLY });
const le64 = (n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
};
const SWAP_BASE_INPUT = [143, 190, 90, 218, 196, 30, 51, 222];

/** Raydium CPMM `swap_base_input` from the owner's account of `inMint` to the other side. */
export async function cpmmSwapInstruction(s: {
  program: Address;
  owner: Address;
  poolAddress: Address;
  pool: PoolView;
  inMint: Address;
  inAccount: Address;
  outAccount: Address;
  amountIn: bigint;
  minOut: bigint;
}): Promise<Instruction> {
  const { pool } = s;
  if (s.inMint !== pool.a.mint && s.inMint !== pool.b.mint) throw new Error('That mint is not in this pool');
  const [from, to] = s.inMint === pool.a.mint ? [pool.a, pool.b] : [pool.b, pool.a];
  if (!pool.ammConfig || !pool.observation || !from.tokenProgram || !to.tokenProgram) throw new Error('Not a CPMM pool');
  return {
    programAddress: s.program,
    accounts: [
      { address: s.owner, role: AccountRole.READONLY_SIGNER },
      r(await pda(s.program, ['vault_and_lp_mint_auth_seed'])),
      r(pool.ammConfig),
      w(s.poolAddress),
      w(s.inAccount),
      w(s.outAccount),
      w(from.vault),
      w(to.vault),
      r(from.tokenProgram),
      r(to.tokenProgram),
      r(from.mint),
      r(to.mint),
      w(pool.observation),
    ],
    data: Uint8Array.of(...SWAP_BASE_INPUT, ...le64(s.amountIn), ...le64(s.minOut)),
  };
}

/** The associated token account, created only if it is missing. */
export async function createAtaIdempotentInstruction(payer: Address, owner: Address, mint: Address, tokenProgram: Address) {
  const address = await ata(owner, mint, tokenProgram);
  const instruction: Instruction = {
    programAddress: ASSOCIATED_TOKEN_PROGRAM,
    accounts: [
      { address: payer, role: AccountRole.WRITABLE_SIGNER },
      w(address),
      r(owner),
      r(mint),
      r(SYSTEM_PROGRAM),
      r(tokenProgram),
    ],
    data: Uint8Array.of(1),
  };
  return { address, instruction };
}

const b64 = getBase64Encoder();

/** The `Sold` event in a transaction's log lines, or null when it has none. */
export function saleFromLogs(logs: readonly string[] | null | undefined): SoldEvent | null {
  for (const line of logs ?? []) {
    if (!line.startsWith('Program data: ')) continue;
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(b64.encode(line.slice('Program data: '.length)));
    } catch {
      continue;
    }
    if (SOLD_EVENT_DISCRIMINATOR.some((b, i) => bytes[i] !== b)) continue;
    return getSoldEventDecoder().decode(bytes);
  }
  return null;
}
