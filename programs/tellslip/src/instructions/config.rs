use anchor_lang::prelude::*;

use crate::{constants::*, error::TellslipError, state::Config};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitConfigArgs {
    pub keepers: [Pubkey; MAX_KEEPERS],
    pub dex_programs: [Pubkey; MAX_DEX],
    pub quote_mints: [Pubkey; MAX_QUOTES],
    pub limits: Limits,
}

/// What the admin may change during the beta.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct Limits {
    pub min_pool_quote: [u64; MAX_QUOTES],
    pub max_guard_quote: [u64; MAX_QUOTES],
    pub global_cap_quote: [u64; MAX_QUOTES],
    pub owner_reserve_bps: u16,
    pub hold_slots: u32,
    pub keeper_window_slots: u32,
}

impl Limits {
    fn check(&self) -> Result<()> {
        require!(self.owner_reserve_bps <= 1_000, TellslipError::OverReserveShare);
        require!((10..=1_000).contains(&self.hold_slots), TellslipError::Overflow);
        require!(self.keeper_window_slots <= 1_000, TellslipError::Overflow);
        Ok(())
    }

    fn apply(&self, c: &mut Config) {
        c.min_pool_quote = self.min_pool_quote;
        c.max_guard_quote = self.max_guard_quote;
        c.global_cap_quote = self.global_cap_quote;
        c.owner_reserve_bps = self.owner_reserve_bps;
        c.hold_slots = self.hold_slots;
        c.keeper_window_slots = self.keeper_window_slots;
    }
}

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ TellslipError::NotUpgradeAuthority)]
    pub program: Program<'info, crate::program::Tellslip>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ TellslipError::NotUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_config(ctx: Context<InitConfig>, args: InitConfigArgs) -> Result<()> {
    args.limits.check()?;
    let c = &mut ctx.accounts.config;
    c.admin = ctx.accounts.admin.key();
    c.keepers = args.keepers;
    c.dex_programs = args.dex_programs;
    c.quote_mints = args.quote_mints;
    c.armed_quote = [0; MAX_QUOTES];
    c.paused = false;
    c.bump = ctx.bumps.config;
    args.limits.apply(c);
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ TellslipError::NotAdmin)]
    pub config: Account<'info, Config>,
}

pub fn handle_update_config(
    ctx: Context<UpdateConfig>,
    keepers: [Pubkey; MAX_KEEPERS],
    limits: Limits,
    paused: bool,
    new_admin: Option<Pubkey>,
) -> Result<()> {
    limits.check()?;
    let c = &mut ctx.accounts.config;
    c.keepers = keepers;
    c.paused = paused;
    limits.apply(c);
    if let Some(a) = new_admin {
        c.admin = a;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn limits(owner_reserve_bps: u16, hold_slots: u32, keeper_window_slots: u32) -> Limits {
        Limits {
            min_pool_quote: [0; MAX_QUOTES],
            max_guard_quote: [0; MAX_QUOTES],
            global_cap_quote: [0; MAX_QUOTES],
            owner_reserve_bps,
            hold_slots,
            keeper_window_slots,
        }
    }

    #[test]
    fn limits_stay_in_their_bounds() {
        assert!(limits(1_000, 10, 1_000).check().is_ok());
        assert!(limits(0, 1_000, 0).check().is_ok());
        assert!(limits(1_001, 50, 75).check().is_err());
        assert!(limits(100, 9, 75).check().is_err());
        assert!(limits(100, 1_001, 75).check().is_err());
        assert!(limits(100, 50, 1_001).check().is_err());
    }
}
