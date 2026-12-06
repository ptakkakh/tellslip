//! PumpSwap: reading `Pool` and building `sell`. Layout from the public IDL
//! (pump-fun/pump-public-docs `idl/pump_amm.json`), after the 8-byte
//! discriminator. Fields appended later read as zero on older pools.

use anchor_lang::prelude::*;

use crate::error::TellslipError;

pub const POOL_DISCRIMINATOR: [u8; 8] = [241, 154, 109, 4, 17, 177, 109, 188];
pub const SELL: [u8; 8] = [51, 230, 133, 164, 1, 127, 131, 173];

const BASE_MINT: usize = 43;
const QUOTE_MINT: usize = 75;
const LP_MINT: usize = 107;
const POOL_BASE_TOKEN_ACCOUNT: usize = 139;
const POOL_QUOTE_TOKEN_ACCOUNT: usize = 171;
const LP_SUPPLY: usize = 203;
/// `i128`, may be negative: fees waiting in the quote vault are subtracted
/// here, so `vault + virtual_quote_reserves` is the liquidity the price uses.
const VIRTUAL_QUOTE_RESERVES: usize = 245;
pub const POOL_MIN_LEN: usize = 211;

fn key_at(d: &[u8], o: usize) -> Pubkey {
    Pubkey::new_from_array(d[o..o + 32].try_into().unwrap())
}

#[derive(Clone, Copy, Debug)]
pub struct Pool {
    pub base_mint: Pubkey,
    pub quote_mint: Pubkey,
    pub lp_mint: Pubkey,
    pub base_vault: Pubkey,
    pub quote_vault: Pubkey,
    pub lp_supply: u64,
    pub virtual_quote_reserves: i128,
}

impl Pool {
    pub fn read(data: &[u8]) -> Result<Self> {
        require!(
            data.len() >= POOL_MIN_LEN && data[..8] == POOL_DISCRIMINATOR,
            TellslipError::BadPool
        );
        let vqr = data
            .get(VIRTUAL_QUOTE_RESERVES..VIRTUAL_QUOTE_RESERVES + 16)
            .map(|b| i128::from_le_bytes(b.try_into().unwrap()))
            .unwrap_or(0);
        Ok(Pool {
            base_mint: key_at(data, BASE_MINT),
            quote_mint: key_at(data, QUOTE_MINT),
            lp_mint: key_at(data, LP_MINT),
            base_vault: key_at(data, POOL_BASE_TOKEN_ACCOUNT),
            quote_vault: key_at(data, POOL_QUOTE_TOKEN_ACCOUNT),
            lp_supply: u64::from_le_bytes(data[LP_SUPPLY..LP_SUPPLY + 8].try_into().unwrap()),
            virtual_quote_reserves: vqr,
        })
    }
}

/// Instruction data for `sell(base_amount_in, min_quote_amount_out)`.
pub fn sell_data(amount_in: u64, minimum_out: u64) -> Vec<u8> {
    let mut d = Vec::with_capacity(24);
    d.extend_from_slice(&SELL);
    d.extend_from_slice(&amount_in.to_le_bytes());
    d.extend_from_slice(&minimum_out.to_le_bytes());
    d
}
