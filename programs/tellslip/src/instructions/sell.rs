use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};

use crate::{
    constants::*,
    cpmm,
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
    /// CHECK: the pool program recorded in the watch, which the config allows.
    #[account(address = watch.dex_program @ TellslipError::DexNotAllowed)]
    pub dex_program: UncheckedAccount<'info>,
    /// CHECK: the pool's vault authority; the pool program checks it.
    pub dex_authority: UncheckedAccount<'info>,
    /// CHECK: the pool's fee config; the pool program checks it.
    pub amm_config: UncheckedAccount<'info>,
    /// CHECK: checked against the guard.
    #[account(mut, address = guard.pool @ TellslipError::GuardMismatch)]
    pub pool_state: UncheckedAccount<'info>,
    #[account(mut, address = watch.base_vault @ TellslipError::GuardMismatch)]
    pub base_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = watch.quote_vault @ TellslipError::GuardMismatch)]
    pub quote_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub quote_token_program: Interface<'info, TokenInterface>,
    #[account(address = guard.mint @ TellslipError::GuardMismatch)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = watch.quote_mint @ TellslipError::GuardMismatch)]
    pub quote_mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: the pool's price observation account; the pool program checks it.
    #[account(mut)]
    pub observation_state: UncheckedAccount<'info>,
}

/// Sells the armed amount into the pool. The guard must be tripped and the
/// condition must still hold; proceeds go to the owner's quote account in
/// this transaction, at no less than the floor. The guard then closes.
pub fn handle_sell<'info>(ctx: Context<'info, Sell<'info>>) -> Result<()> {
    let clock = Clock::get()?;
    let a = &ctx.accounts;
    let g = &a.guard;
    require!(clock.unix_timestamp < g.expires_at, TellslipError::Expired);
    require!(a.config.dex_allowed(a.dex_program.key), TellslipError::DexNotAllowed);

    // Promise 2: only after the trigger, and only while it still holds.
    let r = readings(g, ctx.remaining_accounts)?;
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

    let ix = Instruction {
        program_id: a.dex_program.key(),
        accounts: vec![
            AccountMeta::new_readonly(g.key(), true),
            AccountMeta::new_readonly(a.dex_authority.key(), false),
            AccountMeta::new_readonly(a.amm_config.key(), false),
            AccountMeta::new(a.pool_state.key(), false),
            AccountMeta::new(ota.key(), false),
            AccountMeta::new(a.owner_quote_account.key(), false),
            AccountMeta::new(a.base_vault.key(), false),
            AccountMeta::new(a.quote_vault.key(), false),
            AccountMeta::new_readonly(a.token_program.key(), false),
            AccountMeta::new_readonly(a.quote_token_program.key(), false),
            AccountMeta::new_readonly(a.mint.key(), false),
            AccountMeta::new_readonly(a.quote_mint.key(), false),
            AccountMeta::new(a.observation_state.key(), false),
        ],
        data: cpmm::swap_data(amount_in, floor),
    };
    let infos = [
        g.to_account_info(),
        a.dex_authority.to_account_info(),
        a.amm_config.to_account_info(),
        a.pool_state.to_account_info(),
        ota.to_account_info(),
        a.owner_quote_account.to_account_info(),
        a.base_vault.to_account_info(),
        a.quote_vault.to_account_info(),
        a.token_program.to_account_info(),
        a.quote_token_program.to_account_info(),
        a.mint.to_account_info(),
        a.quote_mint.to_account_info(),
        a.observation_state.to_account_info(),
        a.dex_program.to_account_info(),
    ];
    let (owner, mint, bump) = (g.owner, g.mint, g.bump);
    let seeds: &[&[u8]] = &[GUARD_SEED, owner.as_ref(), mint.as_ref(), &[bump]];
    invoke_signed(&ix, &infos, &[seeds])?;

    // Check the outcome ourselves, whatever the pool program did.
    ctx.accounts.owner_token_account.reload()?;
    ctx.accounts.owner_quote_account.reload()?;
    let a = &ctx.accounts;
    let sold = tokens_before.checked_sub(a.owner_token_account.amount).ok_or(TellslipError::OverSold)?;
    require!(sold <= amount_in, TellslipError::OverSold);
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
