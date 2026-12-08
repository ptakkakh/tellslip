// The arm gates mirrored on the client (arm.rs, token.rs), the CPMM buy and
// the Sold event read back from a sale's logs.
import { AccountRole, address, getBase64Decoder } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { DEX_RAYDIUM_CPMM, RAYDIUM_CPMM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../src/constants';
import { getClosedEventEncoder, getSoldEventEncoder } from '../src/generated';
import { amountOut } from '../src/math';
import type { PoolView } from '../src/pools';
import {
  createAtaIdempotentInstruction,
  cpmmSwapInstruction,
  guardLimits,
  mintRefusal,
  saleFromLogs,
} from '../src/sheet';

const A = address('So11111111111111111111111111111111111111112');
const B = address('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const OWNER = address('4xjEWqTRZNsrfQSScgGe2fj3tkNSEQxqZ9SBJRsrvVVP');
const PROGRAM = address('2KWGQC3n7PxPux4FE42tHvZ5mqFNZCxT68FnuVQTLYMT');

function mint(opts: { authority?: boolean; freeze?: boolean; len?: number; extensions?: number[]; accountType?: number } = {}) {
  const len = opts.len ?? (opts.extensions ? 166 + opts.extensions.length * 4 + 4 : 82);
  const d = new Uint8Array(len);
  if (opts.authority) d[0] = 1;
  if (opts.freeze) d[46] = 1;
  if (len > 165) d[165] = opts.accountType ?? 1;
  let i = 166;
  for (const kind of opts.extensions ?? []) {
    d[i] = kind & 0xff;
    d[i + 1] = kind >> 8;
    i += 4;
  }
  return d;
}

describe('mintRefusal', () => {
  it('passes a plain sealed mint of either token program', () => {
    expect(mintRefusal(TOKEN_PROGRAM, mint())).toBeNull();
    expect(mintRefusal(TOKEN_2022_PROGRAM, mint())).toBeNull();
    expect(mintRefusal(TOKEN_2022_PROGRAM, mint({ extensions: [18, 19, 3, 20, 21, 22, 23] }))).toBeNull();
  });

  it('refuses what arm refuses', () => {
    expect(mintRefusal(OWNER, mint())).toMatch(/token program/);
    expect(mintRefusal(TOKEN_PROGRAM, new Uint8Array(81))).toMatch(/not a mint/);
    expect(mintRefusal(TOKEN_PROGRAM, mint({ authority: true }))).toMatch(/mint more/);
    expect(mintRefusal(TOKEN_PROGRAM, mint({ freeze: true }))).toMatch(/freeze/);
    expect(mintRefusal(TOKEN_2022_PROGRAM, mint({ extensions: [14] }))).toMatch(/extension/);
    expect(mintRefusal(TOKEN_2022_PROGRAM, mint({ extensions: [18, 12] }))).toMatch(/extension/);
    expect(mintRefusal(TOKEN_2022_PROGRAM, mint({ len: 170, accountType: 2 }))).toMatch(/not a mint/);
    expect(mintRefusal(TOKEN_2022_PROGRAM, mint({ len: 165 }))).toMatch(/not a mint/);
  });

  it('walks each extension by its length', () => {
    // MetadataPointer with 2 bytes of value, then a transfer hook ending exactly at the end.
    const d = new Uint8Array(166 + 6 + 4);
    d[165] = 1;
    d.set([18, 0, 2, 0, 0xee, 0xee, 14, 0, 0, 0], 166);
    expect(mintRefusal(TOKEN_2022_PROGRAM, d)).toMatch(/extension/);
    const safe = Uint8Array.from(d);
    safe[172] = 19;
    expect(mintRefusal(TOKEN_2022_PROGRAM, safe)).toBeNull();
    // A long extension: 0x0102 bytes of value, then the bad one.
    const long = new Uint8Array(166 + 4 + 0x0102 + 4);
    long[165] = 1;
    long.set([19, 0, 0x02, 0x01], 166);
    long.set([14, 0, 0, 0], 166 + 4 + 0x0102);
    expect(mintRefusal(TOKEN_2022_PROGRAM, long)).toMatch(/extension/);
    // The Token program never reads past the base mint.
    expect(mintRefusal(TOKEN_PROGRAM, mint({ extensions: [14] }))).toBeNull();
  });

  it('stops at the zero terminator', () => {
    const d = mint({ extensions: [18, 0, 14] });
    expect(mintRefusal(TOKEN_2022_PROGRAM, d)).toBeNull();
  });
});

const limits = {
  base: 100_000_000n,
  quote: 100_000n,
  minPoolQuote: 50_000n,
  maxGuardQuote: 2_000n,
  ownerReserveBps: 100,
  armedQuote: 0n,
  globalCapQuote: 1_000_000n,
  lpSupply: 1_000n,
  lpMintSupply: 10n,
  swapsEnabled: true,
};

describe('guardLimits', () => {
  it('gives the largest amount every beta limit allows', () => {
    const out = guardLimits(limits);
    if ('refused' in out) throw new Error(out.refused);
    // 1% of the base reserve is 1,000,000; 2,000 of quote buys about 2,040,816.
    expect(out.maxAmount).toBe(1_000_000n);
    const tight = guardLimits({ ...limits, maxGuardQuote: 500n });
    if ('refused' in tight) throw new Error(tight.refused);
    expect(amountOut(limits.base, limits.quote, tight.maxAmount)).toBeLessThanOrEqual(500n);
    expect(amountOut(limits.base, limits.quote, tight.maxAmount + 1n)).toBeGreaterThan(500n);
    const global = guardLimits({ ...limits, armedQuote: 1_000_000n - 100n });
    if ('refused' in global) throw new Error(global.refused);
    expect(amountOut(limits.base, limits.quote, global.maxAmount)).toBeLessThanOrEqual(100n);
  });

  it('takes the exact integer bound arm checks', () => {
    const small = { ...limits, base: 100n, quote: 10n, minPoolQuote: 10n, maxGuardQuote: 4n, ownerReserveBps: 10_000, globalCapQuote: 100n };
    // amountOut(100, 10, 99) is 4 and amountOut(100, 10, 100) is 5.
    expect(guardLimits(small)).toEqual({ maxAmount: 99n });
    expect(guardLimits({ ...small, maxGuardQuote: 9n })).toEqual({ maxAmount: 100n });
    expect(guardLimits({ ...small, maxGuardQuote: 8n, ownerReserveBps: 100_000 })).toEqual({ maxAmount: 899n });
  });

  it('has no quote limit when the cap is above the whole reserve', () => {
    const out = guardLimits({ ...limits, maxGuardQuote: 200_000n, globalCapQuote: 10_000_000n, ownerReserveBps: 10_000 });
    expect(out).toEqual({ maxAmount: 100_000_000n });
  });

  it('refuses a pool arm would refuse', () => {
    expect(guardLimits({ ...limits, swapsEnabled: false })).toEqual({ refused: expect.stringMatching(/Swaps/) });
    expect(guardLimits({ ...limits, quote: 49_999n })).toEqual({ refused: expect.stringMatching(/small/) });
    expect(guardLimits({ ...limits, lpSupply: 0n })).toEqual({ refused: expect.stringMatching(/LP/) });
    expect(guardLimits({ ...limits, lpMintSupply: 51n })).toEqual({ refused: expect.stringMatching(/burned/) });
    expect(guardLimits({ ...limits, lpMintSupply: 50n })).toEqual({ maxAmount: 1_000_000n });
    expect(guardLimits({ ...limits, lpMintSupply: 2_000n })).toEqual({ refused: expect.stringMatching(/burned/) });
    expect(guardLimits({ ...limits, armedQuote: 1_000_000n })).toEqual({ refused: expect.stringMatching(/full/) });
    expect(guardLimits({ ...limits, base: 0n })).toEqual({ refused: expect.stringMatching(/small/) });
  });
});

const pool: PoolView = {
  kind: DEX_RAYDIUM_CPMM,
  a: { mint: A, vault: address('6k6cRAkavP6gpidUiUJBSJ5VoycaPaBMXY2ecYDeHg2H'), tokenProgram: TOKEN_PROGRAM, adjust: 0n },
  b: { mint: B, vault: address('JeakKA2LpqtR6XhzsyWJ2DtacfAgzNNSmknJzLLcdXY'), tokenProgram: TOKEN_2022_PROGRAM, adjust: 0n },
  lpMint: address('aYTVVMNvVUZLxFDTko9vayHEBKsp22eBWx96SLKhJLx'),
  lpSupply: 1n,
  swapsEnabled: true,
  quoteMustBeB: false,
  ammConfig: address('5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy'),
  observation: address('3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy'),
};

describe('cpmmSwapInstruction', () => {
  it('swaps side a into side b with the pool program, both vaults and the observation', async () => {
    const ix = await cpmmSwapInstruction({
      program: RAYDIUM_CPMM.devnet,
      owner: OWNER,
      poolAddress: PROGRAM,
      pool,
      inMint: A,
      inAccount: address('11111111111111111111111111111112'),
      outAccount: address('11111111111111111111111111111113'),
      amountIn: 5n,
      minOut: 3n,
    });
    expect(ix.programAddress).toBe(RAYDIUM_CPMM.devnet);
    const accounts = ix.accounts!;
    expect(accounts[0]).toEqual({ address: OWNER, role: AccountRole.READONLY_SIGNER });
    expect(accounts.map((a) => a.address).slice(2)).toEqual([
      pool.ammConfig, PROGRAM, '11111111111111111111111111111112', '11111111111111111111111111111113',
      pool.a.vault, pool.b.vault, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, A, B, pool.observation,
    ]);
    expect([...ix.data!]).toEqual([143, 190, 90, 218, 196, 30, 51, 222, 5, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('swaps side b into side a', async () => {
    const ix = await cpmmSwapInstruction({
      program: RAYDIUM_CPMM.devnet, owner: OWNER, poolAddress: PROGRAM, pool, inMint: B,
      inAccount: A, outAccount: B, amountIn: 1n, minOut: 0n,
    });
    expect(ix.accounts!.map((a) => a.address).slice(6, 12)).toEqual([pool.b.vault, pool.a.vault, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, B, A]);
  });

  it('refuses a mint that is not in the pool, and a pool that is not CPMM', async () => {
    const base = { program: RAYDIUM_CPMM.devnet, owner: OWNER, poolAddress: PROGRAM, inAccount: A, outAccount: B, amountIn: 1n, minOut: 0n };
    await expect(cpmmSwapInstruction({ ...base, pool, inMint: OWNER })).rejects.toThrow(/not in this pool/);
    await expect(cpmmSwapInstruction({ ...base, pool: { ...pool, ammConfig: undefined }, inMint: A })).rejects.toThrow(/CPMM/);
    await expect(cpmmSwapInstruction({ ...base, pool: { ...pool, b: { ...pool.b, tokenProgram: null } }, inMint: A })).rejects.toThrow(/CPMM/);
  });
});

describe('createAtaIdempotentInstruction', () => {
  it('creates the owner ATA only when missing', async () => {
    const { address: ata, instruction } = await createAtaIdempotentInstruction(OWNER, OWNER, A, TOKEN_PROGRAM);
    expect(instruction.data).toEqual(Uint8Array.of(1));
    expect(instruction.accounts!.map((a) => a.address)).toEqual([OWNER, ata, OWNER, A, '11111111111111111111111111111111', TOKEN_PROGRAM]);
    expect(instruction.accounts![0].role).toBe(AccountRole.WRITABLE_SIGNER);
  });
});

const b64 = getBase64Decoder();
const sold = {
  owner: OWNER, mint: A, pool: PROGRAM, amount: 10n, proceeds: 7n, floor: 6n, trippedSlot: 100n, slot: 140n, seller: B,
};

describe('saleFromLogs', () => {
  it('reads the Sold event among other program data', () => {
    const closed = b64.decode(getClosedEventEncoder().encode({ owner: OWNER, mint: A, reason: 0 }));
    const other = b64.decode(getSoldEventEncoder().encode({ ...sold, proceeds: 1n }));
    const bent = getSoldEventEncoder().encode({ ...sold, proceeds: 2n }).slice();
    bent[0] ^= 1;
    const logs = [
      'Program log: Instruction: Sell',
      `Program log: ${other}`,
      `Program data: ${b64.decode(bent)}`,
      `Program data: ${closed}`,
      'Program data: !!not base64!!',
      'Program data: AAAA',
      `Program data: ${b64.decode(getSoldEventEncoder().encode(sold))}`,
    ];
    expect(saleFromLogs(logs)).toEqual(sold);
  });

  it('is null without a sale', () => {
    expect(saleFromLogs(['Program log: hi'])).toBeNull();
    expect(saleFromLogs(null)).toBeNull();
  });
});

