use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;
use solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};

use crate::{
    constants::*,
    dex,
    error::TellslipError,
    instructions::guard::{lp_now, readings},
    math,
    state::{Config, Guard, Watch},
};

#[event]
pub struct Sold {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub amount: u64,
    pub proceeds: u64,
    pub floor: u64,
    pub tripped_slot: u64,
    pub slot: u64,
    pub seller: Pubkey,
}

#[derive(Accounts)]
pub struct Sell<'info> {
    pub seller: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        mut,
        close = owner,
        seeds = [GUARD_SEED, guard.owner.as_ref(), guard.mint.as_ref()],
        bump = guard.bump
    )]
    pub guard: Box<Account<'info, Guard>>,
    /// CHECK: receives the guard's rent; checked against the guard.
    #[account(mut, address = guard.owner @ TellslipError::GuardMismatch)]
    pub owner: UncheckedAccount<'info>,
    #[account(seeds = [WATCH_SEED, guard.pool.as_ref()], bump = watch.bump)]
    pub watch: Box<Account<'info, Watch>>,
    #[account(mut, address = guard.owner_token_account @ TellslipError::GuardMismatch)]
    pub owner_token_account: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = guard.owner_quote_account @ TellslipError::NotOwnerAta)]
    pub owner_quote_account: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: checked against the guard; the pool program reads it.
    #[account(address = guard.pool @ TellslipError::GuardMismatch)]
    pub pool_state: UncheckedAccount<'info>,
    /// CHECK: the pool program recorded in the watch, which the config allows.
    #[account(address = watch.dex_program @ TellslipError::DexNotAllowed)]
    pub dex_program: UncheckedAccount<'info>,
}

/// Sells the armed amount into the pool. The guard must be tripped and the
/// condition must still hold; proceeds go to the owner's quote account in
/// this transaction, at no less than the floor. The guard then closes.
///
/// Remaining accounts: the guard's watched token accounts in order, then the
/// pool program's own accounts for its sell, in its order, with the guard in
/// place of the trader. The program does not trust that list: it checks the
/// outcome on the owner's two accounts after the call.
pub fn handle_sell<'info>(ctx: Context<'info, Sell<'info>>) -> Result<()> {
    let clock = Clock::get()?;
    let a = &ctx.accounts;
    let g = &a.guard;
    require!(clock.unix_timestamp < g.expires_at, TellslipError::Expired);
    require!(a.config.dex_allowed(a.dex_program.key), TellslipError::DexNotAllowed);
    let n = g.watched.len();
    require!(ctx.remaining_accounts.len() > n, TellslipError::WatchedMismatch);
    let (watched, dex_accounts) = ctx.remaining_accounts.split_at(n);

    // Promise 2: only after the trigger, and only while it still holds.
    let r = readings(g, watched)?;
    let holds = math::condition(&r, g.lp_baseline, lp_now(g, &a.pool_state)?);
    require!(g.status == STATUS_TRIPPED && holds, TellslipError::NotTripped);
    if clock.slot < g.tripped_slot.saturating_add(a.config.keeper_window_slots as u64) {
        require!(a.config.is_keeper(a.seller.key), TellslipError::KeeperWindow);
    }

    // Promise 1: only what was armed, and only while the approval is ours.
    let ota = &a.owner_token_account;
    require!(ota.delegate.is_some() && ota.delegate.unwrap() == g.key(), TellslipError::DelegateRevoked);
    let amount_in = g.amount.min(ota.delegated_amount).min(ota.amount);
    require!(amount_in > 0, TellslipError::ZeroAmount);

    // Promise 3: at no less than the floor, to the owner.
    let floor = math::floor_out(a.watch.since(g.tripped_slot), amount_in)
        .ok_or(TellslipError::NotEnoughCheckpoints)?;
    let (tokens_before, quote_before) = (ota.amount, a.owner_quote_account.amount);

    // The sale goes into the guarded pool, nowhere else.
    let guard_key = g.key();
    require!(dex_accounts.iter().any(|i| i.key == a.pool_state.key), TellslipError::GuardMismatch);
    let ix = Instruction {
        program_id: a.dex_program.key(),
        accounts: dex_accounts
            .iter()
            .map(|i| AccountMeta { pubkey: *i.key, is_signer: *i.key == guard_key, is_writable: i.is_writable })
            .collect(),
        data: dex::sell_data(a.watch.dex_kind, amount_in, floor)?,
    };
    let mut infos = dex_accounts.to_vec();
    infos.push(a.dex_program.to_account_info());
    let (owner, mint, bump) = (g.owner, g.mint, g.bump);
    let seeds: &[&[u8]] = &[GUARD_SEED, owner.as_ref(), mint.as_ref(), &[bump]];
    invoke_signed(&ix, &infos, &[seeds])?;

    // Check the outcome ourselves, whatever the pool program did.
    ctx.accounts.owner_token_account.reload()?;
    ctx.accounts.owner_quote_account.reload()?;
    let a = &ctx.accounts;
    let sold = tokens_before.checked_sub(a.owner_token_account.amount).ok_or(TellslipError::OverSold)?;
    require!(sold <= amount_in, TellslipError::OverSold);
    require!(sold == amount_in, TellslipError::SaleIncomplete);
    let proceeds = a.owner_quote_account.amount.checked_sub(quote_before).ok_or(TellslipError::BelowFloor)?;
    require!(proceeds >= floor, TellslipError::BelowFloor);

    let (qi, value, pool, tripped_slot) =
        (a.guard.quote_index as usize, a.guard.quote_value, a.guard.pool, a.guard.tripped_slot);
    let seller = a.seller.key();
    let c = &mut ctx.accounts.config;
    c.armed_quote[qi] = c.armed_quote[qi].saturating_sub(value);

    emit!(Sold { owner, mint, pool, amount: sold, proceeds, floor, tripped_slot, slot: clock.slot, seller });
    Ok(())
}
