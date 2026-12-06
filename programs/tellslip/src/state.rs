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

#[cfg(test)]
mod tests {
    use super::*;

    fn config(dex: [Pubkey; MAX_DEX]) -> Config {
        Config {
            admin: Pubkey::new_unique(),
            keepers: [Pubkey::default(); MAX_KEEPERS],
            dex_programs: dex,
            quote_mints: [Pubkey::default(); MAX_QUOTES],
            min_pool_quote: [0; MAX_QUOTES],
            max_guard_quote: [0; MAX_QUOTES],
            global_cap_quote: [0; MAX_QUOTES],
            armed_quote: [0; MAX_QUOTES],
            owner_reserve_bps: 0,
            hold_slots: 0,
            keeper_window_slots: 0,
            paused: false,
            bump: 0,
        }
    }

    #[test]
    fn only_listed_pool_programs_never_the_empty_slot() {
        let dex = Pubkey::new_unique();
        let c = config([dex, Pubkey::default()]);
        assert!(c.dex_allowed(&dex));
        assert!(!c.dex_allowed(&Pubkey::new_unique()));
        assert!(!c.dex_allowed(&Pubkey::default()));
    }

    fn watch() -> Watch {
        Watch {
            pool: Pubkey::default(),
            dex_program: Pubkey::default(),
            dex_kind: 0,
            base_mint: Pubkey::default(),
            quote_mint: Pubkey::default(),
            quote_index: 0,
            base_vault: Pubkey::default(),
            quote_vault: Pubkey::default(),
            quote_is_token_0: false,
            head: 0,
            count: 0,
            checkpoints: [Checkpoint::default(); RING],
            bump: 0,
        }
    }

    #[test]
    fn the_ring_keeps_the_last_32_checkpoints() {
        let mut w = watch();
        assert_eq!(w.last_slot(), 0);
        for s in 1..=40u64 {
            w.push(Checkpoint { slot: s, base: s, quote: s });
            assert_eq!(w.last_slot(), s);
        }
        assert_eq!(w.count as usize, RING);
        assert_eq!(w.head as usize, 40 % RING);
        let mut slots: Vec<u64> = w.since(0).map(|c| c.slot).collect();
        slots.sort();
        assert_eq!(slots, (9..=40).collect::<Vec<_>>());
    }

    #[test]
    fn since_takes_checkpoints_at_or_after_the_slot() {
        let mut w = watch();
        for s in [5u64, 10, 15] {
            w.push(Checkpoint { slot: s, base: 1, quote: 1 });
        }
        let at = |slot| w.since(slot).map(|c| c.slot).collect::<Vec<_>>();
        assert_eq!(at(10), vec![10, 15]);
        assert_eq!(at(16), Vec::<u64>::new());
        assert_eq!(at(0), vec![5, 10, 15]);
        // An empty checkpoint (slot 0) is never counted.
        let mut w = watch();
        w.count = 2;
        w.checkpoints[1] = Checkpoint { slot: 3, base: 1, quote: 1 };
        assert_eq!(w.since(0).map(|c| c.slot).collect::<Vec<_>>(), vec![3]);
    }
}
