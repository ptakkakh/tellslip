//! Shared by the tests that run real pool programs (`cpmm.rs`, `pumpswap.rs`).
#![allow(dead_code)]

use anchor_lang::{
    prelude::Pubkey,
    solana_program::instruction::{AccountMeta, Instruction},
    InstructionData, ToAccountMetas,
};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use tellslip::error::TellslipError;

pub const TOKEN: Pubkey = anchor_spl::token::ID;
pub const TOKEN_2022: Pubkey = anchor_spl::token_2022::ID;
pub const ATA_PROGRAM: Pubkey = anchor_spl::associated_token::ID;
pub const RENT: Pubkey = anchor_lang::pubkey!("SysvarRent111111111111111111111111111111111");
const COMPUTE_BUDGET: Pubkey = anchor_lang::pubkey!("ComputeBudget111111111111111111111111111111");
pub const SOL: u64 = 1_000_000_000;

pub fn mint_data(supply: u64, decimals: u8) -> Vec<u8> {
    let mut d = vec![0u8; 82];
    d[36..44].copy_from_slice(&supply.to_le_bytes());
    d[44] = decimals;
    d[45] = 1;
    d
}

pub fn token_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(mint.as_ref());
    d[32..64].copy_from_slice(owner.as_ref());
    d[64..72].copy_from_slice(&amount.to_le_bytes());
    d[108] = 1;
    d
}

pub fn put(svm: &mut LiteSVM, key: Pubkey, owner: Pubkey, data: Vec<u8>) {
    let lamports = svm.minimum_balance_for_rent_exemption(data.len()).max(1);
    svm.set_account(key, Account { lamports, data, owner, executable: false, rent_epoch: 0 }).unwrap();
}

pub fn amount(svm: &LiteSVM, key: &Pubkey) -> u64 {
    let d = svm.get_account(key).unwrap().data;
    u64::from_le_bytes(d[64..72].try_into().unwrap())
}

pub fn delegate(svm: &LiteSVM, key: &Pubkey) -> Option<Pubkey> {
    let d = svm.get_account(key).unwrap().data;
    (u32::from_le_bytes(d[72..76].try_into().unwrap()) == 1).then(|| Pubkey::new_from_array(d[76..108].try_into().unwrap()))
}

/// Sends one instruction with a 1.4M compute limit; the error carries the logs.
pub fn send(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Result<(), String> {
    svm.expire_blockhash();
    let mut cu = vec![2u8];
    cu.extend_from_slice(&1_400_000u32.to_le_bytes());
    let budget = Instruction::new_with_bytes(COMPUTE_BUDGET, &cu, vec![]);
    let msg = Message::new_with_blockhash(&[budget, ix], Some(&signers[0].pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?} {:?}", e.err, e.meta.logs))
}

pub fn assert_err(res: Result<(), String>, e: TellslipError) {
    let code = 6000 + e as u32;
    let msg = res.expect_err("expected the transaction to fail");
    assert!(msg.contains(&format!("Custom({code})")), "expected Custom({code}), got {msg}");
}

pub fn ix(data: impl InstructionData, accounts: impl ToAccountMetas, extra: Vec<AccountMeta>) -> Instruction {
    let mut metas = accounts.to_account_metas(None);
    metas.extend(extra);
    Instruction::new_with_bytes(tellslip::id(), &data.data(), metas)
}

pub fn pda(seeds: &[&[u8]], program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(seeds, program).0
}

/// Loads Tellslip and makes `admin` its upgrade authority, as a real deploy would.
pub fn load_tellslip(svm: &mut LiteSVM, admin: &Pubkey) -> Pubkey {
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/tellslip.so"));
    svm.add_program(tellslip::id(), bytes).unwrap();
    let pd = pda(&[tellslip::id().as_ref()], &anchor_lang::solana_program::bpf_loader_upgradeable::ID);
    let mut acc = svm.get_account(&pd).unwrap();
    acc.data[12] = 1;
    acc.data[13..45].copy_from_slice(admin.as_ref());
    svm.set_account(pd, acc).unwrap();
    pd
}

pub const WSOL: Pubkey = anchor_lang::pubkey!("So11111111111111111111111111111111111111112");

/// A native wSOL token account: `is_native` set and the lamports behind it.
pub fn put_wsol(svm: &mut LiteSVM, key: Pubkey, owner: &Pubkey, amount: u64) {
    let mut d = token_data(&WSOL, owner, amount);
    let rent = svm.minimum_balance_for_rent_exemption(165);
    d[109..113].copy_from_slice(&1u32.to_le_bytes());
    d[113..121].copy_from_slice(&rent.to_le_bytes());
    svm.set_account(key, Account { lamports: rent + amount, data: d, owner: TOKEN, executable: false, rent_epoch: 0 }).unwrap();
}
