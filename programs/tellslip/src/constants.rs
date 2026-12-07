//! Fixed rules of the program. The trigger and the floor live here, not in
//! `Config`, so nobody can loosen them after deploy (docs/program.md).

pub const CONFIG_SEED: &[u8] = b"config";
pub const WATCH_SEED: &[u8] = b"watch";
pub const GUARD_SEED: &[u8] = b"guard";

pub const BPS: u64 = 10_000;

/// Sale floor: at least 94% of fair output at the averaged reserves.
pub const FLOOR_BPS: u64 = 9_400;
/// Checkpoints after the trip needed before a sale can be priced.
pub const MIN_CHECKPOINTS: usize = 3;

/// Insider cluster trips when its balance falls 25% below baseline.
pub const INSIDER_FALL_BPS: u64 = 2_500;
/// An early buyer counts as out after selling 90% or more.
pub const EARLY_EXIT_BPS: u64 = 9_000;
/// Early buyers trip when at least this many are out...
pub const EARLY_EXITS_NEEDED: u32 = 2;
/// ...or when their combined balance falls 50% below baseline.
pub const EARLY_FALL_BPS: u64 = 5_000;
/// Raydium pools trip when circulating LP falls 20% below baseline.
pub const LP_FALL_BPS: u64 = 2_000;
/// Arming needs at least 95% of LP burned.
pub const MIN_LP_BURNED_BPS: u64 = 9_500;

/// Arming needs the price to keep at least half its value if the insider
/// cluster sold all it holds in one transaction: a sale that size moves the
/// price before any guard can react.
pub const ONE_SHOT_MIN_PRICE_BPS: u64 = 5_000;

/// A guard lasts 30 days, then anyone may close it.
pub const GUARD_LIFETIME_SECS: i64 = 30 * 24 * 60 * 60;

pub const MAX_WATCHED: usize = 12;
pub const MAX_KEEPERS: usize = 3;
pub const MAX_DEX: usize = 2;
pub const MAX_QUOTES: usize = 2;
pub const RING: usize = 32;

/// Watched wallet classes.
pub const CLASS_INSIDER: u8 = 0;
pub const CLASS_EARLY: u8 = 1;

/// Guard status.
pub const STATUS_ARMED: u8 = 0;
pub const STATUS_TRIPPED: u8 = 1;

/// Pool kinds a `Watch` can read.
pub const DEX_RAYDIUM_CPMM: u8 = 0;
pub const DEX_PUMPSWAP: u8 = 1;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_guard_lasts_thirty_days() {
        assert_eq!(GUARD_LIFETIME_SECS, 2_592_000);
    }
}
