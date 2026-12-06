//! One view over the pools Tellslip can sell into. Each pool has two sides,
//! `a` and `b`; a side's reserve is its vault balance plus a signed
//! adjustment (CPMM: minus the fees held in the vault; PumpSwap: plus the
//! virtual quote reserves on its quote side).

use anchor_lang::prelude::*;

use crate::{constants::*, cpmm, error::TellslipError, pumpswap};

#[derive(Clone, Copy, Debug)]
pub struct Side {
    pub mint: Pubkey,
    pub vault: Pubkey,
    pub adjust: i128,
}

#[derive(Clone, Copy, Debug)]
pub struct PoolView {
    pub kind: u8,
    pub a: Side,
    pub b: Side,
    pub lp_mint: Pubkey,
    pub lp_supply: u64,
    pub swaps_enabled: bool,
    /// PumpSwap only sells its base side for its quote side (`b`).
    pub quote_must_be_b: bool,
}

impl PoolView {
    pub fn read(data: &[u8]) -> Result<Self> {
        require!(data.len() >= 8, TellslipError::BadPool);
        if data[..8] == cpmm::POOL_DISCRIMINATOR {
            let p = cpmm::Pool::read(data)?;
            Ok(PoolView {
                kind: DEX_RAYDIUM_CPMM,
                a: Side { mint: p.mint_0, vault: p.vault_0, adjust: -(p.fees_0 as i128) },
                b: Side { mint: p.mint_1, vault: p.vault_1, adjust: -(p.fees_1 as i128) },
                lp_mint: p.lp_mint,
                lp_supply: p.lp_supply,
                swaps_enabled: p.swaps_enabled(),
                quote_must_be_b: false,
            })
        } else if data[..8] == pumpswap::POOL_DISCRIMINATOR {
            let p = pumpswap::Pool::read(data)?;
            Ok(PoolView {
                kind: DEX_PUMPSWAP,
                a: Side { mint: p.base_mint, vault: p.base_vault, adjust: 0 },
                b: Side { mint: p.quote_mint, vault: p.quote_vault, adjust: p.virtual_quote_reserves },
                lp_mint: p.lp_mint,
                lp_supply: p.lp_supply,
                swaps_enabled: true,
                quote_must_be_b: true,
            })
        } else {
            err!(TellslipError::BadPool)
        }
    }

    /// (base, quote) reserves from the two vault balances.
    pub fn reserves(&self, quote_is_a: bool, base_vault: u64, quote_vault: u64) -> (u64, u64) {
        let (base, quote) = if quote_is_a { (&self.b, &self.a) } else { (&self.a, &self.b) };
        (apply(base_vault, base.adjust), apply(quote_vault, quote.adjust))
    }
}

fn apply(balance: u64, adjust: i128) -> u64 {
    (balance as i128 + adjust).clamp(0, u64::MAX as i128) as u64
}

/// Instruction data selling `amount_in` of the base side for at least `min_out`.
pub fn sell_data(kind: u8, amount_in: u64, min_out: u64) -> Result<Vec<u8>> {
    match kind {
        DEX_RAYDIUM_CPMM => Ok(cpmm::swap_data(amount_in, min_out)),
        DEX_PUMPSWAP => Ok(pumpswap::sell_data(amount_in, min_out)),
        _ => err!(TellslipError::DexNotAllowed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn negative_virtual_reserves_lower_the_quote() {
        assert_eq!(apply(100, -30), 70);
        assert_eq!(apply(100, 50), 150);
        assert_eq!(apply(10, -30), 0);
    }

    #[test]
    fn cpmm_fees_owed_come_off_the_reserves() {
        let mut d = vec![0u8; 637];
        d[..8].copy_from_slice(&cpmm::POOL_DISCRIMINATOR);
        for (o, v) in [(341, 1u64), (357, 2), (397, 4), (349, 10), (365, 20), (405, 40)] {
            d[o..o + 8].copy_from_slice(&v.to_le_bytes());
        }
        let p = PoolView::read(&d).unwrap();
        assert_eq!((p.kind, p.a.adjust, p.b.adjust), (DEX_RAYDIUM_CPMM, -7, -70));
        assert_eq!(p.reserves(false, 100, 1_000), (93, 930));
    }

    #[test]
    fn pumpswap_virtual_quote_reserves_adjust_the_quote() {
        let mut d = vec![0u8; 261];
        d[..8].copy_from_slice(&pumpswap::POOL_DISCRIMINATOR);
        d[245..261].copy_from_slice(&(-5i128).to_le_bytes());
        let p = PoolView::read(&d).unwrap();
        assert_eq!((p.kind, p.a.adjust, p.b.adjust), (DEX_PUMPSWAP, 0, -5));
        d[245..261].copy_from_slice(&(1i128 << 70).to_le_bytes());
        assert_eq!(PoolView::read(&d).unwrap().b.adjust, 1i128 << 70);
        // A pool written before the field existed has no adjustment.
        assert_eq!(PoolView::read(&d[..250]).unwrap().b.adjust, 0);
    }
}
