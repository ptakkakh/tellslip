// Pool readers, mirroring programs/tellslip/src/cpmm.rs, pumpswap.rs and
// dex.rs. Each pool has sides `a` and `b`; a side's reserve is its vault
// balance plus a signed adjustment.
import { type Address, getAddressDecoder } from '@solana/kit';

import { DEX_PUMPSWAP, DEX_RAYDIUM_CPMM } from './constants';

const CPMM_DISCRIMINATOR = [247, 237, 227, 245, 215, 195, 222, 70];
const PUMPSWAP_DISCRIMINATOR = [241, 154, 109, 4, 17, 177, 109, 188];

export type Side = { mint: Address; vault: Address; tokenProgram: Address | null; adjust: bigint };

export type PoolView = {
  kind: number;
  a: Side;
  b: Side;
  lpMint: Address;
  lpSupply: bigint;
  swapsEnabled: boolean;
  /** PumpSwap sells only its base side (`a`) for its quote side (`b`). */
  quoteMustBeB: boolean;
  /** CPMM: fee config and price observation account the swap needs. */
  ammConfig?: Address;
  observation?: Address;
  /** PumpSwap: coin creator, `null` when unset. */
  coinCreator?: Address | null;
  isCashbackCoin?: boolean;
};

const addr = getAddressDecoder();
const key = (d: Uint8Array, o: number) => addr.decode(d.subarray(o, o + 32));
const u64 = (d: Uint8Array, o: number) => new DataView(d.buffer, d.byteOffset + o, 8).getBigUint64(0, true);
const i128 = (d: Uint8Array, o: number) => {
  const v = new DataView(d.buffer, d.byteOffset + o, 16);
  const lo = v.getBigUint64(0, true);
  const hi = v.getBigInt64(8, true);
  return (hi << 64n) + lo;
};
const starts = (d: Uint8Array, disc: number[]) => disc.every((b, i) => d[i] === b);
const DEFAULT = '11111111111111111111111111111111';

export function readPool(data: Uint8Array): PoolView {
  if (data.length >= 413 && starts(data, CPMM_DISCRIMINATOR)) {
    const fees = (a: number, b: number, c: number) => u64(data, a) + u64(data, b) + u64(data, c);
    return {
      kind: DEX_RAYDIUM_CPMM,
      a: { mint: key(data, 168), vault: key(data, 72), tokenProgram: key(data, 232), adjust: -fees(341, 357, 397) },
      b: { mint: key(data, 200), vault: key(data, 104), tokenProgram: key(data, 264), adjust: -fees(349, 365, 405) },
      lpMint: key(data, 136),
      lpSupply: u64(data, 333),
      swapsEnabled: (data[329] & (1 << 2)) === 0,
      quoteMustBeB: false,
      ammConfig: key(data, 8),
      observation: key(data, 296),
    };
  }
  if (data.length >= 211 && starts(data, PUMPSWAP_DISCRIMINATOR)) {
    const creator = data.length >= 243 ? key(data, 211) : null;
    return {
      kind: DEX_PUMPSWAP,
      a: { mint: key(data, 43), vault: key(data, 139), tokenProgram: null, adjust: 0n },
      b: { mint: key(data, 75), vault: key(data, 171), tokenProgram: null, adjust: data.length >= 261 ? i128(data, 245) : 0n },
      lpMint: key(data, 107),
      lpSupply: u64(data, 203),
      swapsEnabled: true,
      quoteMustBeB: true,
      coinCreator: creator === null || creator === DEFAULT ? null : creator,
      isCashbackCoin: data.length >= 245 ? data[244] === 1 : false,
    };
  }
  throw new Error('Not a Raydium CPMM or PumpSwap pool');
}

function apply(balance: bigint, adjust: bigint): bigint {
  const v = balance + adjust;
  return v < 0n ? 0n : v;
}

/** (base, quote) reserves the pool prices with, from the two vault balances. */
export function reserves(pool: PoolView, quoteIsA: boolean, baseVault: bigint, quoteVault: bigint) {
  const [base, quote] = quoteIsA ? [pool.b, pool.a] : [pool.a, pool.b];
  return { base: apply(baseVault, base.adjust), quote: apply(quoteVault, quote.adjust) };
}

/** Which side is the quote, as `init_watch` decides it. */
export function quoteSide(pool: PoolView, quoteMints: Address[]): 'a' | 'b' | null {
  if (quoteMints.includes(pool.b.mint)) return 'b';
  if (!pool.quoteMustBeB && quoteMints.includes(pool.a.mint)) return 'a';
  return null;
}

/** Reads a token account's amount (SPL layout, offset 64). */
export function tokenAmount(data: Uint8Array): bigint {
  return data.length >= 72 ? u64(data, 64) : 0n;
}

/** PumpSwap global config: the fee recipients a trade may name. */
export type PumpGlobalConfig = { protocolFeeRecipients: Address[]; buybackFeeRecipients: Address[] };

export function readPumpGlobalConfig(data: Uint8Array): PumpGlobalConfig {
  const list = (o: number) => Array.from({ length: 8 }, (_, i) => key(data, o + 32 * i));
  return { protocolFeeRecipients: list(57), buybackFeeRecipients: list(643) };
}
