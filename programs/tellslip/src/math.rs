//! Pure functions: the trigger, the hold, the floor. No accounts, so they are
//! unit tested directly and mirrored in the TypeScript SDK.

use crate::constants::*;

/// Constant-product output for `amount_in` into the given reserves.
pub fn amount_out(reserve_in: u64, reserve_out: u64, amount_in: u64) -> u64 {
    let denom = reserve_in as u128 + amount_in as u128;
    if denom == 0 {
        return 0;
    }
    (reserve_out as u128 * amount_in as u128 / denom) as u64
}

/// The share of today's price, in bps, left after `sold` tokens go into a
/// constant-product pool holding `base` of them in one swap: (base / (base +
/// sold))². Fees are left out, which overstates the drop slightly. The ratio
/// is taken to the millionth, so the result lands on every bps, 50% included.
pub fn price_after_bps(base: u64, sold: u128) -> u64 {
    const PPM: u128 = 1_000_000;
    let total = base as u128 + sold;
    if total == 0 {
        return BPS;
    }
    let r = base as u128 * PPM / total;
    (r * r / (PPM * PPM / BPS as u128)) as u64
}

/// The one-shot gate: if the insider cluster sold everything at once, the
/// price would keep at least `ONE_SHOT_MIN_PRICE_BPS` of its value.
pub fn one_shot_ok(base: u64, insiders: u128) -> bool {
    price_after_bps(base, insiders) >= ONE_SHOT_MIN_PRICE_BPS
}

/// `value` is at or below `baseline` reduced by `fall_bps`.
fn fell(value: u64, baseline: u64, fall_bps: u64) -> bool {
    baseline > 0 && (value as u128) * (BPS as u128) <= (baseline as u128) * ((BPS - fall_bps) as u128)
}

/// One watched account: its class, baseline and current balance.
#[derive(Clone, Copy, Debug)]
pub struct Reading {
    pub class: u8,
    pub baseline: u64,
    pub now: u64,
}

/// The trigger condition (docs/program.md, The trigger).
pub fn condition(readings: &[Reading], lp_baseline: u64, lp_now: u64) -> bool {
    let (mut ins_base, mut ins_now) = (0u128, 0u128);
    let (mut early_base, mut early_now) = (0u128, 0u128);
    let mut exits = 0u32;
    for r in readings {
        match r.class {
            CLASS_INSIDER => {
                ins_base += r.baseline as u128;
                ins_now += r.now as u128;
            }
            _ => {
                early_base += r.baseline as u128;
                early_now += r.now as u128;
                if fell(r.now, r.baseline, EARLY_EXIT_BPS) {
                    exits += 1;
                }
            }
        }
    }
    let class_fell = |now: u128, base: u128, bps: u64| {
        base > 0 && now * BPS as u128 <= base * (BPS - bps) as u128
    };
    class_fell(ins_now, ins_base, INSIDER_FALL_BPS)
        || exits >= EARLY_EXITS_NEEDED
        || class_fell(early_now, early_base, EARLY_FALL_BPS)
        || fell(lp_now, lp_baseline, LP_FALL_BPS)
}

/// Hold state after one evaluation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hold {
    pub status: u8,
    pub condition_since: u64,
    pub tripped_slot: u64,
}

/// Advances the hold. The guard trips once the condition has held for
/// `hold_slots`; it falls back to armed as soon as the condition clears.
pub fn step(prev: Hold, holds: bool, slot: u64, hold_slots: u64) -> Hold {
    if !holds {
        return Hold { status: STATUS_ARMED, condition_since: 0, tripped_slot: 0 };
    }
    if prev.status == STATUS_TRIPPED {
        return prev;
    }
    let since = if prev.condition_since == 0 { slot } else { prev.condition_since };
    if slot >= since.saturating_add(hold_slots) {
        Hold { status: STATUS_TRIPPED, condition_since: since, tripped_slot: slot }
    } else {
        Hold { status: STATUS_ARMED, condition_since: since, tripped_slot: 0 }
    }
}

/// Minimum accepted output: `FLOOR_BPS` of fair output at the averaged
/// reserves. `None` when there are too few checkpoints.
pub fn floor_out<'a>(
    checkpoints: impl Iterator<Item = &'a crate::state::Checkpoint>,
    amount: u64,
) -> Option<u64> {
    let (mut n, mut base, mut quote) = (0u128, 0u128, 0u128);
    for c in checkpoints {
        n += 1;
        base += c.base as u128;
        quote += c.quote as u128;
    }
    if (n as usize) < MIN_CHECKPOINTS {
        return None;
    }
    let fair = amount_out((base / n) as u64, (quote / n) as u64, amount);
    Some((fair as u128 * FLOOR_BPS as u128 / BPS as u128) as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::Checkpoint;

    fn r(class: u8, baseline: u64, now: u64) -> Reading {
        Reading { class, baseline, now }
    }

    #[test]
    fn insider_trips_at_25_percent() {
        assert!(!condition(&[r(CLASS_INSIDER, 1000, 751)], 0, 0));
        assert!(condition(&[r(CLASS_INSIDER, 1000, 750)], 0, 0));
        // summed across the class
        assert!(condition(&[r(CLASS_INSIDER, 600, 300), r(CLASS_INSIDER, 400, 400)], 0, 0));
    }

    #[test]
    fn closed_account_counts_as_zero() {
        assert!(condition(&[r(CLASS_INSIDER, 1000, 0)], 0, 0));
    }

    #[test]
    fn early_buyers_need_two_exits() {
        let one = [r(CLASS_EARLY, 100, 5), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100)];
        assert!(!condition(&one, 0, 0));
        let two = [r(CLASS_EARLY, 100, 10), r(CLASS_EARLY, 100, 0), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100), r(CLASS_EARLY, 100, 100)];
        assert!(condition(&two, 0, 0));
    }

    #[test]
    fn early_class_trips_at_half() {
        let half = [r(CLASS_EARLY, 100, 50), r(CLASS_EARLY, 100, 50)];
        assert!(condition(&half, 0, 0));
        let less = [r(CLASS_EARLY, 100, 51), r(CLASS_EARLY, 100, 50)];
        assert!(!condition(&less, 0, 0));
    }

    #[test]
    fn buying_more_does_not_trip() {
        assert!(!condition(&[r(CLASS_INSIDER, 1000, 5000), r(CLASS_EARLY, 100, 200)], 0, 0));
    }

    #[test]
    fn lp_trips_at_20_percent() {
        assert!(!condition(&[], 1000, 801));
        assert!(condition(&[], 1000, 800));
        assert!(!condition(&[], 0, 0));
    }

    #[test]
    fn hold_needs_the_full_window() {
        let armed = Hold { status: STATUS_ARMED, condition_since: 0, tripped_slot: 0 };
        let h = step(armed, true, 100, 50);
        assert_eq!(h, Hold { status: STATUS_ARMED, condition_since: 100, tripped_slot: 0 });
        let h = step(h, true, 149, 50);
        assert_eq!(h.status, STATUS_ARMED);
        let h = step(h, true, 150, 50);
        assert_eq!(h, Hold { status: STATUS_TRIPPED, condition_since: 100, tripped_slot: 150 });
        // a brief transfer back clears it
        let h = step(h, false, 151, 50);
        assert_eq!(h, armed);
    }

    #[test]
    fn price_after_a_one_shot_sale() {
        assert_eq!(price_after_bps(100, 0), BPS);
        // selling as many tokens as the pool holds leaves a quarter of the price
        assert_eq!(price_after_bps(100, 100), 2_500);
        assert_eq!(price_after_bps(0, 0), BPS);
        assert_eq!(price_after_bps(0, 5), 0);
        // no overflow at the extremes: twelve full accounts against a full pool
        assert_eq!(price_after_bps(u64::MAX, u64::MAX as u128 * 12), 59);
    }

    #[test]
    fn one_shot_gate_keeps_at_least_half_the_price() {
        // 1M tokens in the pool: 414_213 sold at once keeps exactly half, one more does not
        assert_eq!(price_after_bps(1_000_000, 414_213), 5_000);
        assert!(one_shot_ok(1_000_000, 414_213));
        assert_eq!(price_after_bps(1_000_000, 414_214), 4_999);
        assert!(!one_shot_ok(1_000_000, 414_214));
        assert!(one_shot_ok(1_000_000, 0));
        assert!(!one_shot_ok(0, 1));
    }

    #[test]
    fn floor_is_94_percent_of_averaged_fair() {
        let cps = [
            Checkpoint { slot: 10, base: 1_000_000, quote: 100_000 },
            Checkpoint { slot: 11, base: 1_000_000, quote: 100_000 },
            Checkpoint { slot: 12, base: 1_000_000, quote: 100_000 },
        ];
        // fair = 100_000 * 10_000 / 1_010_000 = 990
        assert_eq!(amount_out(1_000_000, 100_000, 10_000), 990);
        assert_eq!(floor_out(cps.iter(), 10_000), Some(990 * 9_400 / 10_000));
        assert_eq!(floor_out(cps[..2].iter(), 10_000), None);
    }
}
