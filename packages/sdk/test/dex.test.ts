// The pool programs' sell account lists, in the order their programs read them.
import { readFileSync } from 'node:fs';

import { AccountRole, address } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { repoRoot } from './repo';

import { ASSOCIATED_TOKEN_PROGRAM, PUMP_FEES, PUMPSWAP, PUMPSWAP_GLOBAL_CONFIG, RAYDIUM_CPMM, SYSTEM_PROGRAM, TOKEN_PROGRAM } from '../src/constants';
import { ata, cpmmSellAccounts, pda, pumpswapSellAccounts, seed } from '../src/dex';
import { type PoolView, readPool, readPumpGlobalConfig } from '../src/pools';

const repo = repoRoot();
const cpmm = readPool(new Uint8Array(readFileSync(new URL('./fixtures/cpmm_pool_localnet.bin', import.meta.url))));
const pumpConfig = readPumpGlobalConfig(new Uint8Array(readFileSync(new URL('programs/tellslip/tests/fixtures/pump_global_config.bin', repo))));

const GUARD = address('CDVMm4mCpRsn3NnN5E81ZXPhbvqqrnMq3DnMJC1K6C21');
const POOL = address('HHKCvAJf3M6rBeU8xbeSZH9jcgx8E3FtYEUzsrX4EoiD');
const OWNER_TOKEN = address('6k6cRAkavP6gpidUiUJBSJ5VoycaPaBMXY2ecYDeHg2H');
const OWNER_QUOTE = address('JeakKA2LpqtR6XhzsyWJ2DtacfAgzNNSmknJzLLcdXY');
const CREATOR = address('4xjEWqTRZNsrfQSScgGe2fj3tkNSEQxqZ9SBJRsrvVVP');
const W = AccountRole.WRITABLE;
const R = AccountRole.READONLY;

const side = (pool: PoolView, quoteIsA: boolean) => ({
  guard: GUARD,
  poolAddress: POOL,
  pool,
  quoteIsA,
  ownerTokenAccount: OWNER_TOKEN,
  ownerQuoteAccount: OWNER_QUOTE,
});

describe('pda helpers', () => {
  it('derives the associated token account', async () => {
    const owner = address('2KWGQC3n7PxPux4FE42tHvZ5mqFNZCxT68FnuVQTLYMT');
    const expected = await pda(ASSOCIATED_TOKEN_PROGRAM, [seed(owner), seed(TOKEN_PROGRAM), seed(cpmm.a.mint)]);
    expect(await ata(owner, cpmm.a.mint)).toBe(expected);
    expect(await ata(owner, cpmm.a.mint, PUMP_FEES)).not.toBe(expected);
  });

  it('treats strings as UTF-8 seeds and bytes as they are', async () => {
    const asText = await pda(PUMPSWAP, ['__event_authority']);
    expect(await pda(PUMPSWAP, [new TextEncoder().encode('__event_authority')])).toBe(asText);
  });
});

describe('cpmmSellAccounts', () => {
  it('lists base before quote whichever side the quote is', async () => {
    const program = RAYDIUM_CPMM.devnet;
    const quoteIsA = cpmm.a.mint !== address('5jtbhoRGkN21Qjys3WT5GRJXLz6RExkbZ7UDAZJ7iCJw');
    const [base, quote] = quoteIsA ? [cpmm.b, cpmm.a] : [cpmm.a, cpmm.b];
    const list = await cpmmSellAccounts(program, side(cpmm, quoteIsA));
    expect(list).toEqual([
      { address: GUARD, role: R },
      { address: await pda(program, ['vault_and_lp_mint_auth_seed']), role: R },
      { address: cpmm.ammConfig, role: R },
      { address: POOL, role: W },
      { address: OWNER_TOKEN, role: W },
      { address: OWNER_QUOTE, role: W },
      { address: base.vault, role: W },
      { address: quote.vault, role: W },
      { address: base.tokenProgram, role: R },
      { address: quote.tokenProgram, role: R },
      { address: base.mint, role: R },
      { address: quote.mint, role: R },
      { address: cpmm.observation, role: W },
    ]);
    const flipped = await cpmmSellAccounts(program, side(cpmm, !quoteIsA));
    expect(flipped[6].address).toBe(quote.vault);
    expect(flipped[10].address).toBe(quote.mint);
  });

  it('refuses a pool without the CPMM accounts', async () => {
    const pump = { ...cpmm, ammConfig: undefined };
    await expect(cpmmSellAccounts(RAYDIUM_CPMM.devnet, side(pump, false))).rejects.toThrow('Not a CPMM pool');
    for (const broken of [
      { ...cpmm, observation: undefined },
      { ...cpmm, a: { ...cpmm.a, tokenProgram: null } },
      { ...cpmm, b: { ...cpmm.b, tokenProgram: null } },
    ]) {
      await expect(cpmmSellAccounts(RAYDIUM_CPMM.devnet, side(broken, false))).rejects.toThrow('Not a CPMM pool');
    }
  });
});

describe('pumpswapSellAccounts', () => {
  const programs = { base: TOKEN_PROGRAM, quote: TOKEN_PROGRAM };
  const pump: PoolView = { ...cpmm, kind: 1, quoteMustBeB: true, coinCreator: null, isCashbackCoin: false };

  it('builds the 23-account list for a pool without creator or cashback', async () => {
    const list = await pumpswapSellAccounts(side(pump, false), pumpConfig, programs, () => 0);
    expect(list).toHaveLength(23);
    const fee = pumpConfig.protocolFeeRecipients[0];
    const buyback = pumpConfig.buybackFeeRecipients[0];
    const vaultAuth = await pda(PUMPSWAP, ['creator_vault', seed(SYSTEM_PROGRAM)]);
    expect(list.slice(0, 3)).toEqual([
      { address: POOL, role: W },
      { address: GUARD, role: W },
      { address: PUMPSWAP_GLOBAL_CONFIG, role: R },
    ]);
    expect(list[9]).toEqual({ address: fee, role: R });
    expect(list[10]).toEqual({ address: await ata(fee, pump.b.mint), role: W });
    expect(list[15]).toEqual({ address: await pda(PUMPSWAP, ['__event_authority']), role: R });
    expect(list[17]).toEqual({ address: await ata(vaultAuth, pump.b.mint), role: W });
    expect(list[18]).toEqual({ address: vaultAuth, role: R });
    expect(list[19]).toEqual({ address: await pda(PUMP_FEES, ['fee_config', seed(PUMPSWAP)]), role: R });
    expect(list.slice(-2)).toEqual([
      { address: buyback, role: R },
      { address: await ata(buyback, pump.b.mint), role: W },
    ]);
  });

  it('adds the volume accumulator for cashback coins and the v2 pool for creator coins', async () => {
    const both = await pumpswapSellAccounts(side({ ...pump, isCashbackCoin: true, coinCreator: CREATOR }, false), pumpConfig, programs, () => 1);
    expect(both).toHaveLength(26);
    const uva = await pda(PUMPSWAP, ['user_volume_accumulator', seed(GUARD)]);
    expect(both[21]).toEqual({ address: await ata(uva, pump.b.mint), role: W });
    expect(both[22]).toEqual({ address: uva, role: W });
    expect(both[23]).toEqual({ address: await pda(PUMPSWAP, ['pool-v2', seed(pump.a.mint)]), role: R });
    expect(both[18]).toEqual({ address: await pda(PUMPSWAP, ['creator_vault', seed(CREATOR)]), role: R });
    expect(both[9].address).toBe(pumpConfig.protocolFeeRecipients[1]);
  });

  it('picks recipients at random by default, always from the config', async () => {
    const list = await pumpswapSellAccounts(side(pump, false), pumpConfig, programs);
    expect(pumpConfig.protocolFeeRecipients).toContain(list[9].address);
    expect(pumpConfig.buybackFeeRecipients).toContain(list[21].address);
  });
});
