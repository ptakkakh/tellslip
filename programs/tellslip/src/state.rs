use anchor_lang::prelude::*;

use crate::constants::*;

/// Program-wide settings. Holds only what may change during the beta:
/// keepers and limits. The trigger and the floor are constants.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub keepers: [Pubkey; MAX_KEEPERS],
    /// Pool programs a guard may sell into. Set once at init.
    pub dex_programs: [Pubkey; MAX_DEX],
    /// Quote mints (wSOL, USDC). Set once at init.
    pub quote_mints: [Pubkey; MAX_QUOTES],
    /// Per quote mint, in its base units.
    pub min_pool_quote: [u64; MAX_QUOTES],
    pub max_guard_quote: [u64; MAX_QUOTES],
    pub global_cap_quote: [u64; MAX_QUOTES],
    pub armed_quote: [u64; MAX_QUOTES],
    /// Largest share of the pool's token reserve one guard may arm.
    pub owner_reserve_bps: u16,
    /// Slots the condition must hold before the guard trips.
    pub hold_slots: u32,
    /// Slots after a trip during which only a keeper may sell.
    pub keeper_window_slots: u32,
    /// Stops new guards. Selling and closing always work.
    pub paused: bool,
    pub bump: u8,
}

impl Config {
    pub fn quote_index(&self, mint: &Pubkey) -> Option<usize> {
        self.quote_mints
            .iter()
            .position(|m| m == mint && *m != Pubkey::default())
    }

    pub fn dex_allowed(&self, program: &Pubkey) -> bool {
        *program != Pubkey::default() && self.dex_programs.contains(program)
    }

    pub fn is_keeper(&self, key: &Pubkey) -> bool {
        *key != Pubkey::default() && self.keepers.contains(key)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq, Eq, Debug)]
pub struct Checkpoint {
    pub slot: u64,
    pub base: u64,
    pub quote: u64,
}

/// Per pool: where its reserves live and a ring of reserve checkpoints the
/// sale floor is averaged from.
#[account]
#[derive(InitSpace)]
pub struct Watch {
    pub pool: Pubkey,
    pub dex_program: Pubkey,
    pub dex_kind: u8,
    pub base_mint: Pubkey,
    pub quote_mint: Pubkey,
    pub quote_index: u8,
    pub base_vault: Pubkey,
    pub quote_vault: Pubkey,
    pub quote_is_token_0: bool,
    pub head: u8,
    pub count: u8,
    pub checkpoints: [Checkpoint; RING],
    pub bump: u8,
}

impl Watch {
    pub fn last_slot(&self) -> u64 {
        if self.count == 0 {
            return 0;
        }
        let i = (self.head as usize + RING - 1) % RING;
        self.checkpoints[i].slot
    }

    pub fn push(&mut self, cp: Checkpoint) {
        self.checkpoints[self.head as usize] = cp;
        self.head = ((self.head as usize + 1) % RING) as u8;
        if (self.count as usize) < RING {
            self.count += 1;
        }
    }

    /// Checkpoints taken at or after `slot`, oldest first is not needed: the
    /// average does not depend on order.
    pub fn since(&self, slot: u64) -> impl Iterator<Item = &Checkpoint> {
        self.checkpoints[..self.count as usize]
            .iter()
            .filter(move |c| c.slot >= slot && c.slot != 0)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq, Eq, Debug)]
pub struct Watched {
    pub account: Pubkey,
    pub class: u8,
    pub baseline: u64,
}

/// One per owner and mint.
#[account]
#[derive(InitSpace)]
pub struct Guard {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub owner_token_account: Pubkey,
    pub owner_quote_account: Pubkey,
    /// Token amount approved to this guard.
    pub amount: u64,
    /// Quote value of `amount` when armed, counted against the limits.
    pub quote_value: u64,
    pub quote_index: u8,
    pub armed_slot: u64,
    pub expires_at: i64,
    /// Circulating LP when armed; 0 when the pool has no LP to watch.
    pub lp_baseline: u64,
    pub status: u8,
    /// First slot the condition was seen holding; 0 when it is not.
    pub condition_since: u64,
    pub tripped_slot: u64,
    #[max_len(MAX_WATCHED)]
    pub watched: Vec<Watched>,
    pub bump: u8,
}
