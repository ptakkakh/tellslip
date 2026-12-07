use anchor_lang::prelude::*;

#[error_code]
pub enum TellslipError {
    #[msg("Only the upgrade authority can create the config")]
    NotUpgradeAuthority,
    #[msg("Signer is not the config admin")]
    NotAdmin,
    #[msg("Arming is paused")]
    Paused,
    #[msg("Pool program is not on the allow list")]
    DexNotAllowed,
    #[msg("Pool account could not be read")]
    BadPool,
    #[msg("Pool does not pair the token with an allowed quote mint")]
    QuoteNotAllowed,
    #[msg("Swaps are disabled in this pool")]
    PoolSwapDisabled,
    #[msg("Pool reserve is below the minimum")]
    PoolTooSmall,
    #[msg("Less than 95% of the pool's LP is burned")]
    LpNotBurned,
    #[msg("Mint can still mint or freeze, or has an extension that can block a sale")]
    MintNotAllowed,
    #[msg("Amount must be above zero")]
    ZeroAmount,
    #[msg("Amount is over the beta limit for one guard")]
    OverGuardLimit,
    #[msg("Amount is over the owner's share of the pool reserve")]
    OverReserveShare,
    #[msg("Amount is over the global beta limit")]
    OverGlobalLimit,
    #[msg("Watch list is empty or too long")]
    BadWatchList,
    #[msg("Watched account is not a token account of this mint")]
    BadWatchedAccount,
    #[msg("The owner cannot watch their own wallet")]
    OwnerIsWatched,
    #[msg("Watched accounts do not match the guard")]
    WatchedMismatch,
    #[msg("Account does not match the guard")]
    GuardMismatch,
    #[msg("Proceeds must go to the owner's associated token account")]
    NotOwnerAta,
    #[msg("The trigger has not fired")]
    NotTripped,
    #[msg("The guard has already tripped")]
    AlreadyTripped,
    #[msg("The guard has not expired")]
    NotExpired,
    #[msg("The guard has expired")]
    Expired,
    #[msg("Only a keeper may sell during the keeper window")]
    KeeperWindow,
    #[msg("Not enough price checkpoints since the trip")]
    NotEnoughCheckpoints,
    #[msg("The guard is no longer the delegate on the token account")]
    DelegateRevoked,
    #[msg("Sale returned less than the floor")]
    BelowFloor,
    #[msg("Sale moved more than the armed amount")]
    OverSold,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("The sale did not sell exactly the armed amount")]
    SaleIncomplete,
    #[msg("Insiders hold enough to halve the price in one sale")]
    OneShotDump,
}
