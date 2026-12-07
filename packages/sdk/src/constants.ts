// Mirrors programs/tellslip/src/constants.rs. A test reads the Rust file and
// fails if these drift.
import { address } from '@solana/kit';

export const BPS = 10_000n;
export const FLOOR_BPS = 9_400n;
export const MIN_CHECKPOINTS = 3;
export const INSIDER_FALL_BPS = 2_500n;
export const EARLY_EXIT_BPS = 9_000n;
export const EARLY_EXITS_NEEDED = 2;
export const EARLY_FALL_BPS = 5_000n;
export const LP_FALL_BPS = 2_000n;
export const MIN_LP_BURNED_BPS = 9_500n;
export const ONE_SHOT_MIN_PRICE_BPS = 5_000n;
export const GUARD_LIFETIME_SECS = 30 * 24 * 60 * 60;
export const MAX_WATCHED = 12;
export const RING = 32;

export const CLASS_INSIDER = 0;
export const CLASS_EARLY = 1;
export const STATUS_ARMED = 0;
export const STATUS_TRIPPED = 1;
export const DEX_RAYDIUM_CPMM = 0;
export const DEX_PUMPSWAP = 1;

export type Cluster = 'devnet' | 'mainnet' | 'localnet';

export const RAYDIUM_CPMM = {
  devnet: address('DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb'),
  mainnet: address('CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C'),
  localnet: address('DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb'),
} as const;

export const PUMPSWAP = address('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA');
export const PUMP_FEES = address('pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ');
export const PUMPSWAP_GLOBAL_CONFIG = address('ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw');

export const WSOL = address('So11111111111111111111111111111111111111112');
export const USDC = {
  devnet: address('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
  mainnet: address('EPjFWdd5AufqSSqgM9KCK4C3Y8f3LGKdbuKnYjGcwFRX'),
  localnet: address('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
} as const;

export const TOKEN_PROGRAM = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
export const ASSOCIATED_TOKEN_PROGRAM = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
export const SYSTEM_PROGRAM = address('11111111111111111111111111111111');
