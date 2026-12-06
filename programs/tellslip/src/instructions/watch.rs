use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::{
    constants::*,
    dex::PoolView,
    error::TellslipError,
    state::{Checkpoint, Config, Watch},
};

#[derive(Accounts)]
pub struct InitWatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(init, payer = payer, space = 8 + Watch::INIT_SPACE, seeds = [WATCH_SEED, pool_state.key().as_ref()], bump)]
    pub watch: Account<'info, Watch>,
    /// CHECK: owner must be an allowed pool program; read by layout.
    pub pool_state: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_watch(ctx: Context<InitWatch>) -> Result<()> {
    let config = &ctx.accounts.config;
    let pool_info = &ctx.accounts.pool_state;
    require!(config.dex_allowed(pool_info.owner), TellslipError::DexNotAllowed);
    let pool = PoolView::read(&pool_info.try_borrow_data()?)?;

    let (quote_is_token_0, quote_index) = if let Some(i) = config.quote_index(&pool.b.mint) {
        (false, i)
    } else if let Some(i) = config.quote_index(&pool.a.mint).filter(|_| !pool.quote_must_be_b) {
        (true, i)
    } else {
        return err!(TellslipError::QuoteNotAllowed);
    };

    let w = &mut ctx.accounts.watch;
    w.pool = pool_info.key();
    w.dex_program = *pool_info.owner;
    w.dex_kind = pool.kind;
    w.quote_is_token_0 = quote_is_token_0;
    w.quote_index = quote_index as u8;
    let (quote, base) = if quote_is_token_0 { (pool.a, pool.b) } else { (pool.b, pool.a) };
    (w.quote_mint, w.quote_vault, w.base_mint, w.base_vault) = (quote.mint, quote.vault, base.mint, base.vault);
    w.head = 0;
    w.count = 0;
    w.checkpoints = [Checkpoint::default(); RING];
    w.bump = ctx.bumps.watch;
    Ok(())
}

/// The reserves the pool prices with: vault balances without the fees that
/// sit in them (CPMM), with the virtual quote reserves (PumpSwap).
pub fn reserves(watch: &Watch, pool: &PoolView, base_vault: u64, quote_vault: u64) -> (u64, u64) {
    pool.reserves(watch.quote_is_token_0, base_vault, quote_vault)
}

#[derive(Accounts)]
pub struct Observe<'info> {
    #[account(mut, seeds = [WATCH_SEED, watch.pool.as_ref()], bump = watch.bump)]
    pub watch: Account<'info, Watch>,
    /// CHECK: checked against the watch, read by layout.
    #[account(address = watch.pool @ TellslipError::GuardMismatch)]
    pub pool_state: UncheckedAccount<'info>,
    #[account(address = watch.base_vault @ TellslipError::GuardMismatch)]
    pub base_vault: InterfaceAccount<'info, TokenAccount>,
    #[account(address = watch.quote_vault @ TellslipError::GuardMismatch)]
    pub quote_vault: InterfaceAccount<'info, TokenAccount>,
}

/// Writes one reserve checkpoint per slot. Anyone may call it; a second call
/// in the same slot does nothing.
pub fn handle_observe(ctx: Context<Observe>) -> Result<()> {
    let slot = Clock::get()?.slot;
    let w = &mut ctx.accounts.watch;
    if w.count > 0 && w.last_slot() >= slot {
        return Ok(());
    }
    let pool = PoolView::read(&ctx.accounts.pool_state.try_borrow_data()?)?;
    let (base, quote) = reserves(w, &pool, ctx.accounts.base_vault.amount, ctx.accounts.quote_vault.amount);
    w.push(Checkpoint { slot, base, quote });
    Ok(())
}
