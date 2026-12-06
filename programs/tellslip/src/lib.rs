//! Tellslip: sells the token amount an owner armed, only after the wallets
//! they watch start dumping, paying only the owner. See docs/program.md.

pub mod constants;
pub mod cpmm;
pub mod dex;
pub mod error;
pub mod instructions;
pub mod math;
pub mod pumpswap;
pub mod state;
pub mod token;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x");

#[program]
pub mod tellslip {
    use super::*;

    pub fn init_config(ctx: Context<InitConfig>, args: InitConfigArgs) -> Result<()> {
        instructions::config::handle_init_config(ctx, args)
    }

    pub fn update_config(
        ctx: Context<UpdateConfig>,
        keepers: [Pubkey; MAX_KEEPERS],
        limits: Limits,
        paused: bool,
        new_admin: Option<Pubkey>,
    ) -> Result<()> {
        instructions::config::handle_update_config(ctx, keepers, limits, paused, new_admin)
    }

    pub fn init_watch(ctx: Context<InitWatch>) -> Result<()> {
        instructions::watch::handle_init_watch(ctx)
    }

    pub fn observe(ctx: Context<Observe>) -> Result<()> {
        instructions::watch::handle_observe(ctx)
    }

    /// Remaining accounts: the watched token accounts, in the order of `classes`.
    pub fn arm<'info>(ctx: Context<'info, Arm<'info>>, amount: u64, classes: Vec<u8>) -> Result<()> {
        instructions::arm::handle_arm(ctx, amount, classes)
    }

    /// Remaining accounts: the guard's watched token accounts, in order.
    pub fn trip<'info>(ctx: Context<'info, Trip<'info>>) -> Result<()> {
        instructions::guard::handle_trip(ctx)
    }

    /// Remaining accounts: the guard's watched token accounts, in order.
    pub fn sell<'info>(ctx: Context<'info, Sell<'info>>) -> Result<()> {
        instructions::sell::handle_sell(ctx)
    }

    pub fn close_guard(ctx: Context<CloseGuard>) -> Result<()> {
        instructions::guard::handle_close_guard(ctx)
    }

    /// Remaining accounts: pairs of guard and the token account it guards.
    pub fn revoke_all<'info>(ctx: Context<'info, RevokeAll<'info>>) -> Result<()> {
        instructions::guard::handle_revoke_all(ctx)
    }

    pub fn expire(ctx: Context<Expire>) -> Result<()> {
        instructions::guard::handle_expire(ctx)
    }

    /// Remaining accounts: the new watched token accounts, in the order of `classes`.
    pub fn extend<'info>(ctx: Context<'info, Extend<'info>>, classes: Vec<u8>) -> Result<()> {
        instructions::guard::handle_extend(ctx, classes)
    }
}
