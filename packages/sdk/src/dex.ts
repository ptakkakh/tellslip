// The pool program's own sell accounts, with the guard as the trader. The
// Tellslip program passes these on and checks the outcome itself, so a
// wrong list fails the transaction; it cannot pay anyone but the owner.
import {
  type AccountMeta,
  AccountRole,
  type Address,
  getAddressEncoder,
  getProgramDerivedAddress,
} from '@solana/kit';

import { ASSOCIATED_TOKEN_PROGRAM, PUMP_FEES, PUMPSWAP, PUMPSWAP_GLOBAL_CONFIG, SYSTEM_PROGRAM, TOKEN_PROGRAM } from './constants';
import type { PoolView, PumpGlobalConfig } from './pools';

const enc = getAddressEncoder();
const w = (address: Address): AccountMeta => ({ address, role: AccountRole.WRITABLE });
const r = (address: Address): AccountMeta => ({ address, role: AccountRole.READONLY });

/** An address as a PDA seed. */
export const seed = (a: Address) => enc.encode(a) as Uint8Array;

/** Strings are UTF-8 seeds; pass addresses through `seed`. */
export async function pda(program: Address, seeds: (string | Uint8Array)[]): Promise<Address> {
  const bytes = seeds.map((s) => (typeof s === 'string' ? new TextEncoder().encode(s) : s));
  const [found] = await getProgramDerivedAddress({ programAddress: program, seeds: bytes });
  return found;
}

export function ata(owner: Address, mint: Address, tokenProgram: Address = TOKEN_PROGRAM): Promise<Address> {
  return pda(ASSOCIATED_TOKEN_PROGRAM, [seed(owner), seed(tokenProgram), seed(mint)]);
}

export type SellSide = {
  guard: Address;
  poolAddress: Address;
  pool: PoolView;
  /** True when the quote mint is side `a` (CPMM token_0). */
  quoteIsA: boolean;
  ownerTokenAccount: Address;
  ownerQuoteAccount: Address;
};

/** Raydium CPMM `swap_base_input`, base in, quote out. */
export async function cpmmSellAccounts(program: Address, s: SellSide): Promise<AccountMeta[]> {
  const [base, quote] = s.quoteIsA ? [s.pool.b, s.pool.a] : [s.pool.a, s.pool.b];
  if (!s.pool.ammConfig || !s.pool.observation || !base.tokenProgram || !quote.tokenProgram) {
    throw new Error('Not a CPMM pool');
  }
  return [
    r(s.guard),
    r(await pda(program, ['vault_and_lp_mint_auth_seed'])),
    r(s.pool.ammConfig),
    w(s.poolAddress),
    w(s.ownerTokenAccount),
    w(s.ownerQuoteAccount),
    w(base.vault),
    w(quote.vault),
    r(base.tokenProgram),
    r(quote.tokenProgram),
    r(base.mint),
    r(quote.mint),
    w(s.pool.observation),
  ];
}

/**
 * PumpSwap `sell`, as `@pump-fun/pump-swap-sdk` 2.2.0 builds it
 * (`sellInstructionsNoPool`). `pick` chooses among the eight recipients.
 */
export async function pumpswapSellAccounts(
  s: SellSide,
  config: PumpGlobalConfig,
  tokenPrograms: { base: Address; quote: Address },
  pick: (n: number) => number = (n) => Math.floor(Math.random() * n),
): Promise<AccountMeta[]> {
  const { pool } = s;
  const fee = config.protocolFeeRecipients[pick(config.protocolFeeRecipients.length)];
  const buyback = config.buybackFeeRecipients[pick(config.buybackFeeRecipients.length)];
  const creator = pool.coinCreator ?? SYSTEM_PROGRAM;
  const vaultAuth = await pda(PUMPSWAP, ['creator_vault', seed(creator)]);
  const accounts: AccountMeta[] = [
    w(s.poolAddress),
    w(s.guard),
    r(PUMPSWAP_GLOBAL_CONFIG),
    r(pool.a.mint),
    r(pool.b.mint),
    w(s.ownerTokenAccount),
    w(s.ownerQuoteAccount),
    w(pool.a.vault),
    w(pool.b.vault),
    r(fee),
    w(await ata(fee, pool.b.mint, tokenPrograms.quote)),
    r(tokenPrograms.base),
    r(tokenPrograms.quote),
    r(SYSTEM_PROGRAM),
    r(ASSOCIATED_TOKEN_PROGRAM),
    r(await pda(PUMPSWAP, ['__event_authority'])),
    r(PUMPSWAP),
    w(await ata(vaultAuth, pool.b.mint, tokenPrograms.quote)),
    r(vaultAuth),
    r(await pda(PUMP_FEES, ['fee_config', seed(PUMPSWAP)])),
    r(PUMP_FEES),
  ];
  if (pool.isCashbackCoin) {
    const uva = await pda(PUMPSWAP, ['user_volume_accumulator', seed(s.guard)]);
    accounts.push(w(await ata(uva, pool.b.mint, tokenPrograms.quote)), w(uva));
  }
  if (pool.coinCreator) accounts.push(r(await pda(PUMPSWAP, ['pool-v2', seed(pool.a.mint)])));
  accounts.push(r(buyback), w(await ata(buyback, pool.b.mint, tokenPrograms.quote)));
  return accounts;
}
