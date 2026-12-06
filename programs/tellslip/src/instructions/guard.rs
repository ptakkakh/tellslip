use anchor_lang::{prelude::*, AccountsClose};
use anchor_spl::token_interface::{self, Revoke, TokenAccount, TokenInterface};

use crate::{
    constants::*,
    dex::PoolView,
    error::TellslipError,
    instructions::arm::build_watched,
    math::{self, Hold, Reading},
    state::{Config, Guard},
    token,
};

#[event]
pub struct Tripped {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub slot: u64,
}

#[event]
pub struct Closed {
    pub owner: Pubkey,
    pub mint: Pubkey,
    /// 0 owner closed, 1 expired.
    pub reason: u8,
}

/// Reads the watched accounts, which must be passed in the guard's order.
pub fn readings(guard: &Guard, accounts: &[AccountInfo]) -> Result<Vec<Reading>> {
    require!(accounts.len() == guard.watched.len(), TellslipError::WatchedMismatch);
    guard
        .watched
        .iter()
        .zip(accounts)
        .map(|(w, info)| {
            require_keys_eq!(*info.key, w.account, TellslipError::WatchedMismatch);
            Ok(Reading { class: w.class, baseline: w.baseline, now: token::watched_balance(info, &guard.mint) })
        })
        .collect()
}

/// Circulating LP now, or 0 when the guard does not watch LP.
pub fn lp_now(guard: &Guard, pool_state: &AccountInfo) -> Result<u64> {
    if guard.lp_baseline == 0 {
        return Ok(0);
    }
    Ok(PoolView::read(&pool_state.try_borrow_data()?)?.lp_supply)
}

/// Releases the guard's quote value from the global limit.
fn release(config: &mut Config, guard: &Guard) {
    let i = guard.quote_index as usize;
    config.armed_quote[i] = config.armed_quote[i].saturating_sub(guard.quote_value);
}

/// Revokes the approval if this guard is still the delegate. An approval the
/// owner gave to someone else since is left alone.
fn revoke_if_delegate<'info>(
    guard: &Pubkey,
    token_account: &InterfaceAccount<'info, TokenAccount>,
    owner: &AccountInfo<'info>,
    token_program: &Pubkey,
) -> Result<()> {
    if token_account.delegate.is_some() && token_account.delegate.unwrap() == *guard {
        token_interface::revoke(CpiContext::new(
            *token_program,
            Revoke { source: token_account.to_account_info(), authority: owner.clone() },
        ))?;
    }
    Ok(())
}

#[derive(Accounts)]
pub struct Trip<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [GUARD_SEED, guard.owner.as_ref(), guard.mint.as_ref()], bump = guard.bump)]
    pub guard: Account<'info, Guard>,
    /// CHECK: checked against the guard, read by layout.
    #[account(address = guard.pool @ TellslipError::GuardMismatch)]
    pub pool_state: UncheckedAccount<'info>,
}

/// Anyone may call it. Starts the hold when the condition is first seen,
/// trips the guard once it has held long enough, and clears it as soon as
/// the condition stops holding.
pub fn handle_trip<'info>(ctx: Context<'info, Trip<'info>>) -> Result<()> {
    let clock = Clock::get()?;
    let g = &ctx.accounts.guard;
    require!(clock.unix_timestamp < g.expires_at, TellslipError::Expired);
    let r = readings(g, ctx.remaining_accounts)?;
    let holds = math::condition(&r, g.lp_baseline, lp_now(g, &ctx.accounts.pool_state)?);
    let prev = Hold { status: g.status, condition_since: g.condition_since, tripped_slot: g.tripped_slot };
    let next = math::step(prev, holds, clock.slot, ctx.accounts.config.hold_slots as u64);

    let g = &mut ctx.accounts.guard;
    g.status = next.status;
    g.condition_since = next.condition_since;
    g.tripped_slot = next.tripped_slot;
    if prev.status != STATUS_TRIPPED && next.status == STATUS_TRIPPED {
        emit!(Tripped { owner: g.owner, mint: g.mint, slot: clock.slot });
    }
    Ok(())
}

#[derive(Accounts)]
pub struct CloseGuard<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        close = owner,
        has_one = owner @ TellslipError::GuardMismatch,
        seeds = [GUARD_SEED, guard.owner.as_ref(), guard.mint.as_ref()],
        bump = guard.bump
    )]
    pub guard: Account<'info, Guard>,
    #[account(mut, address = guard.owner_token_account @ TellslipError::GuardMismatch)]
    pub owner_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_close_guard(ctx: Context<CloseGuard>) -> Result<()> {
    let a = &ctx.accounts;
    revoke_if_delegate(&a.guard.key(), &a.owner_token_account, &a.owner.to_account_info(), &a.token_program.key())?;
    let (owner, mint) = (a.guard.owner, a.guard.mint);
    let guard = (*ctx.accounts.guard).clone();
    release(&mut ctx.accounts.config, &guard);
    emit!(Closed { owner, mint, reason: 0 });
    Ok(())
}

#[derive(Accounts)]
pub struct RevokeAll<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    pub token_program: Program<'info, anchor_spl::token::Token>,
    pub token_2022_program: Program<'info, anchor_spl::token_2022::Token2022>,
}

/// Closes every guard passed in and revokes its approval. Remaining accounts
/// come in pairs: guard, then the owner's token account it guards.
pub fn handle_revoke_all<'info>(ctx: Context<'info, RevokeAll<'info>>) -> Result<()> {
    let rem = ctx.remaining_accounts;
    require!(!rem.is_empty() && rem.len().is_multiple_of(2), TellslipError::GuardMismatch);
    let owner_info = ctx.accounts.owner.to_account_info();
    for pair in rem.chunks(2) {
        let guard: Account<'info, Guard> = Account::try_from(&pair[0])?;
        require_keys_eq!(guard.owner, owner_info.key(), TellslipError::GuardMismatch);
        require_keys_eq!(guard.owner_token_account, pair[1].key(), TellslipError::GuardMismatch);
        let token_account: InterfaceAccount<'info, TokenAccount> = InterfaceAccount::try_from(&pair[1])?;
        revoke_if_delegate(&guard.key(), &token_account, &owner_info, pair[1].owner)?;
        release(&mut ctx.accounts.config, &guard);
        emit!(Closed { owner: guard.owner, mint: guard.mint, reason: 0 });
        guard.close(owner_info.clone())?;
    }
    Ok(())
}

#[derive(Accounts)]
pub struct Expire<'info> {
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        close = owner,
        seeds = [GUARD_SEED, guard.owner.as_ref(), guard.mint.as_ref()],
        bump = guard.bump
    )]
    pub guard: Account<'info, Guard>,
    /// CHECK: receives the guard's rent; checked against the guard.
    #[account(mut, address = guard.owner @ TellslipError::GuardMismatch)]
    pub owner: UncheckedAccount<'info>,
}

/// Anyone may close a guard after 30 days. The rent goes back to the owner.
/// The token approval stays in the wallet with nothing able to use it: only
/// the owner can revoke it, and "Revoke all" does.
pub fn handle_expire(ctx: Context<Expire>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(now >= ctx.accounts.guard.expires_at, TellslipError::NotExpired);
    let guard = (*ctx.accounts.guard).clone();
    release(&mut ctx.accounts.config, &guard);
    emit!(Closed { owner: guard.owner, mint: guard.mint, reason: 1 });
    Ok(())
}

#[derive(Accounts)]
pub struct Extend<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        has_one = owner @ TellslipError::GuardMismatch,
        seeds = [GUARD_SEED, guard.owner.as_ref(), guard.mint.as_ref()],
        bump = guard.bump
    )]
    pub guard: Account<'info, Guard>,
    /// CHECK: checked against the guard, read by layout.
    #[account(address = guard.pool @ TellslipError::GuardMismatch)]
    pub pool_state: UncheckedAccount<'info>,
}

/// Another 30 days with a refreshed watch list and new baselines. Only while
/// armed: a tripped guard cannot be talked out of selling.
pub fn handle_extend<'info>(ctx: Context<'info, Extend<'info>>, classes: Vec<u8>) -> Result<()> {
    let clock = Clock::get()?;
    let g = &ctx.accounts.guard;
    require!(g.status == STATUS_ARMED, TellslipError::AlreadyTripped);
    let watched = build_watched(&g.owner, &g.owner_token_account, &g.mint, &classes, ctx.remaining_accounts)?;
    let lp = if g.lp_baseline == 0 { 0 } else { PoolView::read(&ctx.accounts.pool_state.try_borrow_data()?)?.lp_supply };
    let g = &mut ctx.accounts.guard;
    g.watched = watched;
    g.lp_baseline = lp;
    g.condition_since = 0;
    g.expires_at = clock.unix_timestamp + GUARD_LIFETIME_SECS;
    Ok(())
}
