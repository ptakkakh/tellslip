//! Reading SPL token accounts and mints without deserialising through a
//! typed wrapper, for accounts passed as remaining accounts.

use anchor_lang::prelude::*;

use crate::error::TellslipError;

pub fn is_token_program(key: &Pubkey) -> bool {
    *key == anchor_spl::token::ID || *key == anchor_spl::token_2022::ID
}

const ACCOUNT_LEN: usize = 165;
const STATE_INITIALIZED: u8 = 1;

/// Balance of a watched token account. A closed or emptied account, or one
/// that no longer holds `mint`, reads as zero.
pub fn watched_balance(info: &AccountInfo, mint: &Pubkey) -> u64 {
    if !is_token_program(info.owner) {
        return 0;
    }
    let Ok(data) = info.try_borrow_data() else { return 0 };
    if data.len() < ACCOUNT_LEN || data[108] != STATE_INITIALIZED || data[0..32] != mint.to_bytes() {
        return 0;
    }
    u64::from_le_bytes(data[64..72].try_into().unwrap())
}

/// Wallet that owns a token account, checked to hold `mint`.
pub fn token_account_owner(info: &AccountInfo, mint: &Pubkey) -> Result<Pubkey> {
    require!(is_token_program(info.owner), TellslipError::BadWatchedAccount);
    let data = info.try_borrow_data()?;
    require!(
        data.len() >= ACCOUNT_LEN && data[108] == STATE_INITIALIZED && data[0..32] == mint.to_bytes(),
        TellslipError::BadWatchedAccount
    );
    Ok(Pubkey::new_from_array(data[32..64].try_into().unwrap()))
}

/// Token-2022 extensions that cannot stop or skim a sale.
const SAFE_EXTENSIONS: &[u16] = &[
    3,  // MintCloseAuthority: closes only at zero supply
    18, // MetadataPointer
    19, // TokenMetadata
    20, // GroupPointer
    21, // TokenGroup
    22, // GroupMemberPointer
    23, // TokenGroupMember
];

/// Refuses a mint with a freeze authority, or a Token-2022 mint with any
/// extension outside `SAFE_EXTENSIONS` (transfer hook, permanent delegate,
/// transfer fee, pausable, non-transferable, default frozen state...).
pub fn check_mint(info: &AccountInfo) -> Result<()> {
    require!(is_token_program(info.owner), TellslipError::MintNotAllowed);
    let data = info.try_borrow_data()?;
    require!(data.len() >= 82, TellslipError::MintNotAllowed);
    // freeze_authority: COption<Pubkey> at 46
    require!(data[46..50] == [0, 0, 0, 0], TellslipError::MintNotAllowed);
    if *info.owner == anchor_spl::token::ID || data.len() == 82 {
        return Ok(());
    }
    // Token-2022: base mint padded to 165, account type at 165, then TLV.
    require!(data.len() > ACCOUNT_LEN && data[ACCOUNT_LEN] == 1, TellslipError::MintNotAllowed);
    let mut i = ACCOUNT_LEN + 1;
    while i + 4 <= data.len() {
        let kind = u16::from_le_bytes([data[i], data[i + 1]]);
        let len = u16::from_le_bytes([data[i + 2], data[i + 3]]) as usize;
        if kind == 0 {
            break;
        }
        require!(SAFE_EXTENSIONS.contains(&kind), TellslipError::MintNotAllowed);
        i += 4 + len;
    }
    Ok(())
}
