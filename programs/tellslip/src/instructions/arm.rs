use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_interface::{self, ApproveChecked, Mint, TokenAccount, TokenInterface},
};

use crate::{
    constants::*,
    dex::PoolView,
    error::TellslipError,
    instructions::watch::reserves,
    math::{amount_out, one_shot_ok},
    state::{Config, Guard, Watch, Watched},
    token,
};

#[event]
pub struct Armed {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub amount: u64,
    pub quote_value: u64,
    pub watched: u8,
    pub expires_at: i64,
}

#[derive(Accounts)]
pub struct Arm<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Guard::INIT_SPACE,
        seeds = [GUARD_SEED, owner.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub guard: Box<Account<'info, Guard>>,
    #[account(
        seeds = [WATCH_SEED, watch.pool.as_ref()],
        bump = watch.bump,
        constraint = watch.base_mint == mint.key() @ TellslipError::GuardMismatch
    )]
    pub watch: Box<Account<'info, Watch>>,
    /// CHECK: checked against the watch, read by layout.
    #[account(address = watch.pool @ TellslipError::GuardMismatch)]
    pub pool_state: UncheckedAccount<'info>,
    /// CHECK: checked against the pool's LP mint in the handler.
    pub lp_mint: UncheckedAccount<'info>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = owner,
        token::token_program = token_program
    )]
    pub owner_token_account: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = watch.quote_mint @ TellslipError::GuardMismatch, mint::token_program = quote_token_program)]
    pub quote_mint: Box<InterfaceAccount<'info, Mint>>,
    /// Proceeds go here and only here.
    #[account(
        associated_token::mint = quote_mint,
        associated_token::authority = owner,
        associated_token::token_program = quote_token_program
    )]
    pub owner_quote_account: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = watch.base_vault @ TellslipError::GuardMismatch)]
    pub base_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = watch.quote_vault @ TellslipError::GuardMismatch)]
    pub quote_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub quote_token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Builds the watch list from remaining accounts, with each one's balance
/// now as its baseline. Shared by `arm` and `extend`.
pub fn build_watched<'info>(
    owner: &Pubkey,
    owner_token_account: &Pubkey,
    mint: &Pubkey,
    classes: &[u8],
    accounts: &[AccountInfo<'info>],
) -> Result<Vec<Watched>> {
    require!(
        !classes.is_empty() && classes.len() <= MAX_WATCHED && classes.len() == accounts.len(),
        TellslipError::BadWatchList
    );
    let mut out: Vec<Watched> = Vec::with_capacity(classes.len());
    for (info, &class) in accounts.iter().zip(classes) {
        require!(class == CLASS_INSIDER || class == CLASS_EARLY, TellslipError::BadWatchList);
        require!(info.key != owner_token_account, TellslipError::OwnerIsWatched);
        require!(out.iter().all(|w| w.account != *info.key), TellslipError::BadWatchList);
        let wallet = token::token_account_owner(info, mint)?;
        require!(wallet != *owner, TellslipError::OwnerIsWatched);
        out.push(Watched { account: *info.key, class, baseline: token::watched_balance(info, mint) });
    }
    Ok(out)
}

/// Circulating LP supply of a mint account (SPL layout: supply at 36).
pub fn mint_supply(info: &AccountInfo) -> Result<u64> {
    require!(token::is_token_program(info.owner), TellslipError::BadPool);
    let d = info.try_borrow_data()?;
    require!(d.len() >= 82, TellslipError::BadPool);
    Ok(u64::from_le_bytes(d[36..44].try_into().unwrap()))
}

pub fn handle_arm<'info>(ctx: Context<'info, Arm<'info>>, amount: u64, classes: Vec<u8>) -> Result<()> {
    let a = &ctx.accounts;
    let config = &a.config;
    require!(!config.paused, TellslipError::Paused);
    require!(amount > 0, TellslipError::ZeroAmount);
    token::check_mint(&a.mint.to_account_info())?;

    // The pool: allowed program, swaps on, big enough, LP burned.
    let pool_info = &a.pool_state;
    require!(
        *pool_info.owner == a.watch.dex_program && config.dex_allowed(pool_info.owner),
        TellslipError::DexNotAllowed
    );
    let pool = PoolView::read(&pool_info.try_borrow_data()?)?;
    require!(pool.swaps_enabled, TellslipError::PoolSwapDisabled);
    let qi = a.watch.quote_index as usize;
    let (base, quote) = reserves(&a.watch, &pool, a.base_vault.amount, a.quote_vault.amount);
    require!(quote >= config.min_pool_quote[qi], TellslipError::PoolTooSmall);

    require_keys_eq!(a.lp_mint.key(), pool.lp_mint, TellslipError::BadPool);
    require!(pool.lp_supply > 0, TellslipError::BadPool);
    let burned = pool.lp_supply.saturating_sub(mint_supply(&a.lp_mint)?);
    require!(
        burned as u128 * BPS as u128 >= pool.lp_supply as u128 * MIN_LP_BURNED_BPS as u128,
        TellslipError::LpNotBurned
    );

    // Beta limits.
    let quote_value = amount_out(base, quote, amount);
    require!(quote_value <= config.max_guard_quote[qi], TellslipError::OverGuardLimit);
    require!(
        amount as u128 * BPS as u128 <= base as u128 * config.owner_reserve_bps as u128,
        TellslipError::OverReserveShare
    );
    let armed_total = config.armed_quote[qi].checked_add(quote_value).ok_or(TellslipError::Overflow)?;
    require!(armed_total <= config.global_cap_quote[qi], TellslipError::OverGlobalLimit);

    let owner = a.owner.key();
    let watched = build_watched(
        &owner,
        &a.owner_token_account.key(),
        &a.mint.key(),
        &classes,
        ctx.remaining_accounts,
    )?;

    // The one-shot gate: insiders who could halve the price in one sale would
    // move it before any guard reacts (docs/program.md, What arming refuses).
    let insiders: u128 = watched.iter().filter(|w| w.class == CLASS_INSIDER).map(|w| w.baseline as u128).sum();
    require!(one_shot_ok(base, insiders), TellslipError::OneShotDump);

    // Approve exactly `amount` to the guard, signed by the owner.
    token_interface::approve_checked(
        CpiContext::new(
            a.token_program.key(),
            ApproveChecked {
                to: a.owner_token_account.to_account_info(),
                mint: a.mint.to_account_info(),
                delegate: a.guard.to_account_info(),
                authority: a.owner.to_account_info(),
            },
        ),
        amount,
        a.mint.decimals,
    )?;

    let clock = Clock::get()?;
    let expires_at = clock.unix_timestamp + GUARD_LIFETIME_SECS;
    let n = watched.len() as u8;
    let (mint, pool_key, ota, oqa) = (
        a.mint.key(),
        a.watch.pool,
        a.owner_token_account.key(),
        a.owner_quote_account.key(),
    );

    ctx.accounts.config.armed_quote[qi] = armed_total;
    let g = &mut ctx.accounts.guard;
    g.owner = owner;
    g.mint = mint;
    g.pool = pool_key;
    g.owner_token_account = ota;
    g.owner_quote_account = oqa;
    g.amount = amount;
    g.quote_value = quote_value;
    g.quote_index = qi as u8;
    g.armed_slot = clock.slot;
    g.expires_at = expires_at;
    g.lp_baseline = pool.lp_supply;
    g.status = STATUS_ARMED;
    g.condition_since = 0;
    g.tripped_slot = 0;
    g.watched = watched;
    g.bump = ctx.bumps.guard;

    emit!(Armed { owner, mint, pool: pool_key, amount, quote_value, watched: n, expires_at });
    Ok(())
}
