// Pool readers against a real CPMM pool account (made on localnet by the
// keeper's practice tooling) and against hand-built PumpSwap layouts.
import { readFileSync } from 'node:fs';

import { type Address, address, getAddressEncoder } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { DEX_PUMPSWAP, DEX_RAYDIUM_CPMM, TOKEN_PROGRAM, USDC } from '../src/constants';
import { quoteSide, readPool, reserves, tokenAmount } from '../src/pools';

const enc = getAddressEncoder();
const cpmm = new Uint8Array(readFileSync(new URL('./fixtures/cpmm_pool_localnet.bin', import.meta.url)));

const BASE = address('5jtbhoRGkN21Qjys3WT5GRJXLz6RExkbZ7UDAZJ7iCJw');
const QUOTE = address('ATikWvMjicDEBMfU85myYGNXNFm8XDArRQefyUcbGZsT');
const MINT_A = address('So11111111111111111111111111111111111111112');
const MINT_B = USDC.mainnet;
const VAULT_A = address('6k6cRAkavP6gpidUiUJBSJ5VoycaPaBMXY2ecYDeHg2H');
const VAULT_B = address('JeakKA2LpqtR6XhzsyWJ2DtacfAgzNNSmknJzLLcdXY');
const LP = address('aYTVVMNvVUZLxFDTko9vayHEBKsp22eBWx96SLKhJLx');
const CREATOR = address('4xjEWqTRZNsrfQSScgGe2fj3tkNSEQxqZ9SBJRsrvVVP');

const PUMP_DISC = [241, 154, 109, 4, 17, 177, 109, 188];

/** A PumpSwap pool account of `len` bytes with the fields the reader uses. */
function pumpPool(len: number, opts: { creator?: Address; cashback?: boolean; adjust?: bigint } = {}) {
  const d = new Uint8Array(len);
  d.set(PUMP_DISC, 0);
  const put = (o: number, a: Address) => d.set(enc.encode(a), o);
  put(43, MINT_A);
  put(75, MINT_B);
  put(107, LP);
  put(139, VAULT_A);
  put(171, VAULT_B);
  new DataView(d.buffer).setBigUint64(203, 123_456n, true);
  if (len >= 243 && opts.creator) put(211, opts.creator);
  if (len >= 245 && opts.cashback) d[244] = 1;
  if (len >= 261 && opts.adjust !== undefined) {
    const v = new DataView(d.buffer, 245, 16);
    v.setBigUint64(0, BigInt.asUintN(64, opts.adjust), true);
    v.setBigInt64(8, opts.adjust >> 64n, true);
  }
  return d;
}

describe('readPool, Raydium CPMM', () => {
  const pool = readPool(cpmm);

  it('reads the sides, LP and accounts of a real pool', () => {
    expect(pool.kind).toBe(DEX_RAYDIUM_CPMM);
    expect([pool.a.mint, pool.b.mint].sort()).toEqual([BASE, QUOTE].sort());
    expect([pool.a.vault, pool.b.vault].sort()).toEqual([VAULT_A, VAULT_B].sort());
    expect(pool.lpMint).toBe(LP);
    expect(pool.lpSupply).toBeGreaterThan(0n);
    expect(pool.swapsEnabled).toBe(true);
    expect(pool.quoteMustBeB).toBe(false);
    expect(pool.ammConfig).toBe(address('5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy'));
    expect(pool.observation).toBeTypeOf('string');
    expect(pool.a.tokenProgram).toBe(TOKEN_PROGRAM);
    expect(pool.a.adjust).toBeLessThanOrEqual(0n);
  });

  it('sees swaps disabled in status bit 2', () => {
    const d = cpmm.slice();
    d[329] |= 1 << 2;
    expect(readPool(d).swapsEnabled).toBe(false);
    d[329] = 1 << 1;
    expect(readPool(d).swapsEnabled).toBe(true);
  });

  it('subtracts the three fee buckets of each side', () => {
    const d = cpmm.slice();
    const v = new DataView(d.buffer);
    for (const [o, x] of [[341, 1n], [357, 2n], [397, 4n], [349, 10n], [365, 20n], [405, 40n]] as const) v.setBigUint64(o, x, true);
    const p = readPool(d);
    expect(p.a.adjust).toBe(-7n);
    expect(p.b.adjust).toBe(-70n);
  });

  it('refuses a truncated CPMM account', () => {
    expect(() => readPool(cpmm.subarray(0, 412))).toThrow('Not a Raydium CPMM or PumpSwap pool');
  });
});

describe('readPool, PumpSwap', () => {
  it('reads the oldest 211-byte layout with no creator and no adjustment', () => {
    const p = readPool(pumpPool(211));
    expect(p.kind).toBe(DEX_PUMPSWAP);
    expect(p.a).toEqual({ mint: MINT_A, vault: VAULT_A, tokenProgram: null, adjust: 0n });
    expect(p.b).toEqual({ mint: MINT_B, vault: VAULT_B, tokenProgram: null, adjust: 0n });
    expect(p.lpMint).toBe(LP);
    expect(p.lpSupply).toBe(123_456n);
    expect(p.swapsEnabled).toBe(true);
    expect(p.quoteMustBeB).toBe(true);
    expect(p.coinCreator).toBeNull();
    expect(p.isCashbackCoin).toBe(false);
  });

  it('treats the default address as no creator', () => {
    expect(readPool(pumpPool(243)).coinCreator).toBeNull();
    expect(readPool(pumpPool(243, { creator: CREATOR })).coinCreator).toBe(CREATOR);
  });

  it('reads the cashback flag from byte 244', () => {
    expect(readPool(pumpPool(245, { cashback: true })).isCashbackCoin).toBe(true);
    expect(readPool(pumpPool(245)).isCashbackCoin).toBe(false);
    expect(readPool(pumpPool(244)).isCashbackCoin).toBe(false);
  });

  it('reads the signed quote adjustment, positive and negative', () => {
    expect(readPool(pumpPool(261, { adjust: 5_000n })).b.adjust).toBe(5_000n);
    expect(readPool(pumpPool(261, { adjust: -5_000n })).b.adjust).toBe(-5_000n);
    expect(readPool(pumpPool(261, { adjust: 1n << 70n })).b.adjust).toBe(1n << 70n);
    expect(readPool(pumpPool(260, { adjust: 5_000n })).b.adjust).toBe(0n);
  });

  it('refuses a short account and an unknown discriminator', () => {
    expect(() => readPool(pumpPool(210))).toThrow();
    const d = pumpPool(300);
    d[0] = 0;
    expect(() => readPool(d)).toThrow('Not a Raydium CPMM or PumpSwap pool');
  });
});

describe('reserves and quote side', () => {
  const pool = readPool(pumpPool(261, { adjust: -100n }));

  it('applies the adjustment to the quote side and never goes below zero', () => {
    expect(reserves(pool, false, 1_000n, 500n)).toEqual({ base: 1_000n, quote: 400n });
    expect(reserves(pool, false, 1_000n, 50n)).toEqual({ base: 1_000n, quote: 0n });
  });

  it('swaps the sides when the quote is side a', () => {
    expect(reserves(pool, true, 1_000n, 500n)).toEqual({ base: 900n, quote: 500n });
  });

  it('picks side b first, side a only when the pool allows it', () => {
    expect(quoteSide(pool, [MINT_B])).toBe('b');
    expect(quoteSide(pool, [MINT_A])).toBeNull();
    const c = readPool(cpmm);
    expect(quoteSide(c, [c.a.mint])).toBe('a');
    expect(quoteSide(c, [c.b.mint, c.a.mint])).toBe('b');
    expect(quoteSide(c, [MINT_B])).toBeNull();
  });
});

describe('tokenAmount', () => {
  it('reads offset 64 and treats a short account as empty', () => {
    const d = new Uint8Array(165);
    new DataView(d.buffer).setBigUint64(64, 42n, true);
    expect(tokenAmount(d)).toBe(42n);
    expect(tokenAmount(d.subarray(0, 72))).toBe(42n);
    expect(tokenAmount(d.subarray(0, 71))).toBe(0n);
  });
});
