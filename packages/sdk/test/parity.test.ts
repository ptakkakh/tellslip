// The SDK must agree with the program and with the deployed pool programs.
import { readFileSync } from 'node:fs';

import { address } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { repoRoot } from './repo';

import * as c from '../src/constants';
import { pda, seed } from '../src/dex';
import { findConfigPda } from '../src/generated';
import { readPumpGlobalConfig } from '../src/pools';

const repo = repoRoot();

describe('constants', () => {
  it('match programs/tellslip/src/constants.rs', () => {
    const rust = readFileSync(new URL('programs/tellslip/src/constants.rs', repo), 'utf8');
    const value = (name: string) => {
      const m = rust.match(new RegExp(`pub const ${name}: [^=]+= ([^;]+);`));
      if (!m) throw new Error(`${name} missing in constants.rs`);
      return m[1].replace(/_/g, '').trim();
    };
    for (const name of ['FLOOR_BPS', 'INSIDER_FALL_BPS', 'EARLY_EXIT_BPS', 'EARLY_FALL_BPS', 'LP_FALL_BPS', 'MIN_LP_BURNED_BPS', 'ONE_SHOT_MIN_PRICE_BPS']) {
      expect(BigInt(value(name)), name).toBe((c as Record<string, unknown>)[name]);
    }
    for (const name of ['MIN_CHECKPOINTS', 'EARLY_EXITS_NEEDED', 'MAX_WATCHED', 'RING', 'CLASS_INSIDER', 'CLASS_EARLY', 'DEX_RAYDIUM_CPMM', 'DEX_PUMPSWAP']) {
      expect(Number(value(name)), name).toBe((c as Record<string, unknown>)[name]);
    }
  });
});

describe('addresses', () => {
  it('config PDA matches the Solana CLI', async () => {
    const [config] = await findConfigPda();
    expect(config).toBe(address('CDVMm4mCpRsn3NnN5E81ZXPhbvqqrnMq3DnMJC1K6C21'));
  });

  it('PumpSwap creator vault for a pool without a coin creator', async () => {
    // The value PumpSwap on devnet expects (tests/pumpswap.rs).
    expect(await pda(c.PUMPSWAP, ['creator_vault', seed(c.SYSTEM_PROGRAM)])).toBe(
      address('8N3GDaZ2iwN65oxVatKTLPNooAVUJTbfiVJ1ahyqwjSk'),
    );
  });

  it('CPMM AMM config 0 on devnet', async () => {
    expect(await pda(c.RAYDIUM_CPMM.devnet, ['amm_config', new Uint8Array([0, 0])])).toBe(
      address('5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy'),
    );
  });

  it('reads the PumpSwap fee recipients from the devnet config', () => {
    const bytes = readFileSync(new URL('programs/tellslip/tests/fixtures/pump_global_config.bin', repo));
    const cfg = readPumpGlobalConfig(new Uint8Array(bytes));
    expect(cfg.protocolFeeRecipients[0]).toBe('12e2F4DKkD3Lff6WPYsU7Xd76SHPEyN9T8XSsTJNF8oT');
    expect(cfg.buybackFeeRecipients[0]).toBe('5YxQFdt3Tr9zJLvkFccqXVUwhdTWJQc1fFg2YPbxvxeD');
  });
});
