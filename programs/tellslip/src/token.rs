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

/// Refuses a mint that can still mint or freeze, or a Token-2022 mint with any
/// extension outside `SAFE_EXTENSIONS` (transfer hook, permanent delegate,
/// transfer fee, pausable, non-transferable, default frozen state...).
pub fn check_mint(info: &AccountInfo) -> Result<()> {
    require!(is_token_program(info.owner), TellslipError::MintNotAllowed);
    let data = info.try_borrow_data()?;
    require!(data.len() >= 82, TellslipError::MintNotAllowed);
    // mint_authority: COption<Pubkey> at 0. New supply could go to a wallet
    // nobody watches and be sold without any watched balance falling.
    require!(data[0..4] == [0, 0, 0, 0], TellslipError::MintNotAllowed);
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

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: Pubkey = anchor_spl::token::ID;
    const TOKEN_2022: Pubkey = anchor_spl::token_2022::ID;

    fn token_account(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
        let mut d = vec![0u8; ACCOUNT_LEN];
        d[0..32].copy_from_slice(mint.as_ref());
        d[32..64].copy_from_slice(owner.as_ref());
        d[64..72].copy_from_slice(&amount.to_le_bytes());
        d[108] = STATE_INITIALIZED;
        d
    }

    /// Runs `f` with an account owned by `program` holding `data`.
    fn with<R>(program: &Pubkey, data: &mut [u8], f: impl FnOnce(&AccountInfo) -> R) -> R {
        let key = Pubkey::new_unique();
        let mut lamports = 1u64;
        let info = AccountInfo::new(&key, false, false, &mut lamports, data, program, false);
        f(&info)
    }

    #[test]
    fn only_the_two_token_programs() {
        assert!(is_token_program(&TOKEN));
        assert!(is_token_program(&TOKEN_2022));
        assert!(!is_token_program(&Pubkey::new_unique()));
        assert!(!is_token_program(&Pubkey::default()));
    }

    #[test]
    fn watched_balance_reads_only_a_live_account_of_the_mint() {
        let (mint, owner) = (Pubkey::new_unique(), Pubkey::new_unique());
        let mut d = token_account(&mint, &owner, 42);
        assert_eq!(with(&TOKEN, &mut d, |i| watched_balance(i, &mint)), 42);
        assert_eq!(with(&TOKEN_2022, &mut d, |i| watched_balance(i, &mint)), 42);
        // Not a token program, another mint, closed, too short.
        assert_eq!(with(&Pubkey::new_unique(), &mut d, |i| watched_balance(i, &mint)), 0);
        assert_eq!(with(&TOKEN, &mut d, |i| watched_balance(i, &Pubkey::new_unique())), 0);
        let mut closed = token_account(&mint, &owner, 42);
        closed[108] = 0;
        assert_eq!(with(&TOKEN, &mut closed, |i| watched_balance(i, &mint)), 0);
        let mut short = token_account(&mint, &owner, 42)[..ACCOUNT_LEN - 1].to_vec();
        assert_eq!(with(&TOKEN, &mut short, |i| watched_balance(i, &mint)), 0);
        // Token-2022 accounts are longer than 165 bytes.
        let mut long = token_account(&mint, &owner, 7);
        long.extend_from_slice(&[2, 0, 0, 0]);
        assert_eq!(with(&TOKEN_2022, &mut long, |i| watched_balance(i, &mint)), 7);
    }

    #[test]
    fn token_account_owner_is_the_wallet_holding_the_mint() {
        let (mint, owner) = (Pubkey::new_unique(), Pubkey::new_unique());
        let mut d = token_account(&mint, &owner, 1);
        assert_eq!(with(&TOKEN, &mut d, |i| token_account_owner(i, &mint)).unwrap(), owner);
        assert!(with(&Pubkey::new_unique(), &mut d, |i| token_account_owner(i, &mint)).is_err());
        assert!(with(&TOKEN, &mut d, |i| token_account_owner(i, &Pubkey::new_unique())).is_err());
        let mut closed = token_account(&mint, &owner, 1);
        closed[108] = 0;
        assert!(with(&TOKEN, &mut closed, |i| token_account_owner(i, &mint)).is_err());
        let mut short = token_account(&mint, &owner, 1)[..100].to_vec();
        assert!(with(&TOKEN, &mut short, |i| token_account_owner(i, &mint)).is_err());
    }

    fn mint(freeze: bool) -> Vec<u8> {
        let mut d = vec![0u8; 82];
        d[44] = 6;
        d[45] = 1;
        if freeze {
            d[46] = 1;
            d[50..82].copy_from_slice(Pubkey::new_unique().as_ref());
        }
        d
    }

    /// A Token-2022 mint with the given (extension, value) entries.
    fn mint_2022(exts: &[(u16, &[u8])]) -> Vec<u8> {
        let mut d = mint(false);
        d.resize(ACCOUNT_LEN, 0);
        d.push(1); // account type: mint
        for (kind, value) in exts {
            d.extend_from_slice(&kind.to_le_bytes());
            d.extend_from_slice(&(value.len() as u16).to_le_bytes());
            d.extend_from_slice(value);
        }
        d
    }

    fn ok(program: &Pubkey, mut d: Vec<u8>) -> bool {
        with(program, &mut d, |i| check_mint(i).is_ok())
    }

    #[test]
    fn mints_that_can_still_mint_are_refused() {
        for program in [TOKEN, TOKEN_2022] {
            let mut d = mint(false);
            d[0] = 1;
            d[4..36].copy_from_slice(Pubkey::new_unique().as_ref());
            assert!(!ok(&program, d));
        }
        // Any non-zero tag counts: the option is not read as a bool.
        let mut d = mint(false);
        d[3] = 1;
        assert!(!ok(&TOKEN, d));
    }

    #[test]
    fn plain_mints_pass_unless_they_can_freeze() {
        assert!(ok(&TOKEN, mint(false)));
        assert!(!ok(&TOKEN, mint(true)));
        assert!(ok(&TOKEN_2022, mint(false)));
        assert!(!ok(&TOKEN_2022, mint(true)));
        assert!(!ok(&Pubkey::new_unique(), mint(false)));
        assert!(!ok(&TOKEN, mint(false)[..81].to_vec()));
    }

    #[test]
    fn token_2022_passes_only_harmless_extensions() {
        let metadata_pointer = [0xAB; 64];
        let close_authority = [0xCD; 32];
        assert!(ok(&TOKEN_2022, mint_2022(&[])));
        assert!(ok(&TOKEN_2022, mint_2022(&[(18, &metadata_pointer), (3, &close_authority), (19, &[0xEF; 7])])));
        // Every one is read: a harmful extension after harmless ones is found.
        assert!(!ok(&TOKEN_2022, mint_2022(&[(18, &metadata_pointer), (3, &close_authority), (12, &[0x11; 32])])));
        assert!(!ok(&TOKEN_2022, mint_2022(&[(14, &[0x22; 64])]))); // transfer hook
        assert!(!ok(&TOKEN_2022, mint_2022(&[(1, &[0x33; 108])]))); // transfer fee config
        // Kind 0 ends the list; what follows is padding.
        assert!(ok(&TOKEN_2022, mint_2022(&[(18, &metadata_pointer), (0, &[]), (12, &[0x11; 32])])));
        // An entry cut short at the end is not read.
        let mut cut = mint_2022(&[(18, &metadata_pointer)]);
        cut.extend_from_slice(&[12, 0, 32]);
        assert!(ok(&TOKEN_2022, cut));
    }

    #[test]
    fn token_2022_needs_the_mint_account_type() {
        let mut d = mint_2022(&[(18, &[0; 64])]);
        d[ACCOUNT_LEN] = 2;
        assert!(!ok(&TOKEN_2022, d));
        // Longer than a base mint but no room for the account type.
        let mut d = mint(false);
        d.resize(ACCOUNT_LEN, 0);
        assert!(!ok(&TOKEN_2022, d));
        // The legacy program never has extensions to read.
        let mut legacy = mint_2022(&[(12, &[0x11; 32])]);
        legacy[ACCOUNT_LEN] = 2;
        assert!(ok(&TOKEN, legacy));
    }
}
