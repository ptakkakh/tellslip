//! Raydium CPMM: reading `PoolState` and building `swap_base_input`.
//! Layout from raydium-io/raydium-cp-swap `states/pool.rs` (packed, after
//! the 8-byte discriminator). Checked against live pools in `data/d1/`.

use anchor_lang::prelude::*;

use crate::error::TellslipError;

pub const POOL_DISCRIMINATOR: [u8; 8] = [247, 237, 227, 245, 215, 195, 222, 70];
pub const SWAP_BASE_INPUT: [u8; 8] = [143, 190, 90, 218, 196, 30, 51, 222];
pub const AUTH_SEED: &[u8] = b"vault_and_lp_mint_auth_seed";
/// Bit 2 of `status` disables swaps.
pub const STATUS_SWAP_DISABLED: u8 = 1 << 2;

const AMM_CONFIG: usize = 8;
const TOKEN_0_VAULT: usize = 72;
const TOKEN_1_VAULT: usize = 104;
const LP_MINT: usize = 136;
const TOKEN_0_MINT: usize = 168;
const TOKEN_1_MINT: usize = 200;
const TOKEN_0_PROGRAM: usize = 232;
const TOKEN_1_PROGRAM: usize = 264;
const OBSERVATION_KEY: usize = 296;
const STATUS: usize = 329;
const LP_SUPPLY: usize = 333;
const PROTOCOL_FEES_0: usize = 341;
const PROTOCOL_FEES_1: usize = 349;
const FUND_FEES_0: usize = 357;
const FUND_FEES_1: usize = 365;
const CREATOR_FEES_0: usize = 397;
const CREATOR_FEES_1: usize = 405;
pub const POOL_MIN_LEN: usize = 413;

fn key_at(d: &[u8], o: usize) -> Pubkey {
    Pubkey::new_from_array(d[o..o + 32].try_into().unwrap())
}

fn u64_at(d: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(d[o..o + 8].try_into().unwrap())
}

#[derive(Clone, Copy, Debug)]
pub struct Pool {
    pub amm_config: Pubkey,
    pub vault_0: Pubkey,
    pub vault_1: Pubkey,
    pub lp_mint: Pubkey,
    pub mint_0: Pubkey,
    pub mint_1: Pubkey,
    pub program_0: Pubkey,
    pub program_1: Pubkey,
    pub observation: Pubkey,
    pub status: u8,
    pub lp_supply: u64,
    /// Fees held in each vault that are not liquidity.
    pub fees_0: u64,
    pub fees_1: u64,
}

impl Pool {
    pub fn read(data: &[u8]) -> Result<Self> {
        require!(
            data.len() >= POOL_MIN_LEN && data[..8] == POOL_DISCRIMINATOR,
            TellslipError::BadPool
        );
        let fees = |a: usize, b: usize, c: usize| {
            u64_at(data, a)
                .checked_add(u64_at(data, b))
                .and_then(|s| s.checked_add(u64_at(data, c)))
        };
        Ok(Pool {
            amm_config: key_at(data, AMM_CONFIG),
            vault_0: key_at(data, TOKEN_0_VAULT),
            vault_1: key_at(data, TOKEN_1_VAULT),
            lp_mint: key_at(data, LP_MINT),
            mint_0: key_at(data, TOKEN_0_MINT),
            mint_1: key_at(data, TOKEN_1_MINT),
            program_0: key_at(data, TOKEN_0_PROGRAM),
            program_1: key_at(data, TOKEN_1_PROGRAM),
            observation: key_at(data, OBSERVATION_KEY),
            status: data[STATUS],
            lp_supply: u64_at(data, LP_SUPPLY),
            fees_0: fees(PROTOCOL_FEES_0, FUND_FEES_0, CREATOR_FEES_0).ok_or(TellslipError::Overflow)?,
            fees_1: fees(PROTOCOL_FEES_1, FUND_FEES_1, CREATOR_FEES_1).ok_or(TellslipError::Overflow)?,
        })
    }

    pub fn swaps_enabled(&self) -> bool {
        self.status & STATUS_SWAP_DISABLED == 0
    }
}

pub fn authority(program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[AUTH_SEED], program).0
}

/// Instruction data for `swap_base_input(amount_in, minimum_amount_out)`.
pub fn swap_data(amount_in: u64, minimum_out: u64) -> Vec<u8> {
    let mut d = Vec::with_capacity(24);
    d.extend_from_slice(&SWAP_BASE_INPUT);
    d.extend_from_slice(&amount_in.to_le_bytes());
    d.extend_from_slice(&minimum_out.to_le_bytes());
    d
}
