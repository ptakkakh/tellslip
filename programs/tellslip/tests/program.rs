//! The program's promises, tested in LiteSVM (docs/qa.md, Program tests that
//! must exist). The pool is a Raydium CPMM `PoolState` built byte by byte;
//! the swap itself is tested against the real CPMM program in `tests/cpmm.rs`.

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{instruction::{AccountMeta, Instruction}, system_program},
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::associated_token::get_associated_token_address_with_program_id as ata;
use litesvm::LiteSVM;
use solana_account::Account;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use tellslip::{constants::*, error::TellslipError, state::*, InitConfigArgs, Limits};

const TOKEN: Pubkey = anchor_spl::token::ID;
const CPMM: Pubkey = anchor_lang::pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const SOL: u64 = 1_000_000_000;

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    keeper: Keypair,
    owner: Keypair,
    config: Pubkey,
    mint: Pubkey,
    quote_mint: Pubkey,
    pool: Pubkey,
    lp_mint: Pubkey,
    base_vault: Pubkey,
    quote_vault: Pubkey,
    watch: Pubkey,
    owner_ta: Pubkey,
    owner_qa: Pubkey,
    /// Watched token accounts: two insiders, then four early buyers.
    watched: Vec<(Pubkey, Keypair, u8)>,
}

// ---------- raw SPL accounts ----------

fn mint_data(supply: u64, freeze: Option<Pubkey>) -> Vec<u8> {
    let mut d = vec![0u8; 82];
    d[36..44].copy_from_slice(&supply.to_le_bytes());
    d[44] = 6;
    d[45] = 1;
    if let Some(f) = freeze {
        d[46..50].copy_from_slice(&1u32.to_le_bytes());
        d[50..82].copy_from_slice(f.as_ref());
    }
    d
}

fn token_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(mint.as_ref());
    d[32..64].copy_from_slice(owner.as_ref());
    d[64..72].copy_from_slice(&amount.to_le_bytes());
    d[108] = 1;
    d
}

fn put(svm: &mut LiteSVM, key: Pubkey, owner: Pubkey, data: Vec<u8>) {
    let lamports = svm.minimum_balance_for_rent_exemption(data.len()).max(1);
    svm.set_account(key, Account { lamports, data, owner, executable: false, rent_epoch: 0 }).unwrap();
}

fn set_amount(svm: &mut LiteSVM, key: Pubkey, amount: u64) {
    let mut acc = svm.get_account(&key).unwrap();
    acc.data[64..72].copy_from_slice(&amount.to_le_bytes());
    svm.set_account(key, acc).unwrap();
}

fn amount(svm: &LiteSVM, key: &Pubkey) -> u64 {
    let d = svm.get_account(key).unwrap().data;
    u64::from_le_bytes(d[64..72].try_into().unwrap())
}

/// (delegate, delegated_amount) of a token account.
fn delegation(svm: &LiteSVM, key: &Pubkey) -> (Option<Pubkey>, u64) {
    let d = svm.get_account(key).unwrap().data;
    let tag = u32::from_le_bytes(d[72..76].try_into().unwrap());
    let del = (tag == 1).then(|| Pubkey::new_from_array(d[76..108].try_into().unwrap()));
    (del, u64::from_le_bytes(d[121..129].try_into().unwrap()))
}

/// Raydium CPMM PoolState, token_0 = quote, token_1 = the guarded mint.
fn pool_data(e: &Env, lp_supply: u64, status: u8) -> Vec<u8> {
    let mut d = vec![0u8; 637];
    d[..8].copy_from_slice(&tellslip::cpmm::POOL_DISCRIMINATOR);
    let mut key = |o: usize, k: &Pubkey| d[o..o + 32].copy_from_slice(k.as_ref());
    key(72, &e.quote_vault);
    key(104, &e.base_vault);
    key(136, &e.lp_mint);
    key(168, &e.quote_mint);
    key(200, &e.mint);
    key(232, &TOKEN);
    key(264, &TOKEN);
    d[329] = status;
    d[333..341].copy_from_slice(&lp_supply.to_le_bytes());
    d
}

// ---------- transactions ----------

fn send(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Result<(), String> {
    svm.expire_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&signers[0].pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?}", e.err))
}

/// Sends and returns the program's event payloads ("Program data:" logs).
fn send_events(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Vec<Vec<u8>> {
    use base64::Engine;
    svm.expire_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&signers[0].pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    let meta = svm.send_transaction(tx).expect("transaction failed");
    meta.logs
        .iter()
        .filter_map(|l| l.strip_prefix("Program data: "))
        .map(|d| base64::engine::general_purpose::STANDARD.decode(d).unwrap())
        .collect()
}

/// Sets a token account's delegate (and delegated amount) directly.
fn set_delegate(svm: &mut LiteSVM, key: Pubkey, delegate: Option<Pubkey>, delegated: u64) {
    let mut acc = svm.get_account(&key).unwrap();
    acc.data[72..76].copy_from_slice(&(delegate.is_some() as u32).to_le_bytes());
    acc.data[76..108].copy_from_slice(delegate.unwrap_or_default().as_ref());
    acc.data[121..129].copy_from_slice(&delegated.to_le_bytes());
    svm.set_account(key, acc).unwrap();
}

fn assert_err(res: Result<(), String>, e: TellslipError) {
    let code = 6000 + e as u32;
    let msg = res.expect_err("expected the transaction to fail");
    assert!(msg.contains(&format!("Custom({code})")), "expected Custom({code}), got {msg}");
}

fn ix(data: impl InstructionData, accounts: impl ToAccountMetas, extra: Vec<AccountMeta>) -> Instruction {
    let mut metas = accounts.to_account_metas(None);
    metas.extend(extra);
    Instruction::new_with_bytes(tellslip::id(), &data.data(), metas)
}

fn guard_key(e: &Env) -> Pubkey {
    Pubkey::find_program_address(&[GUARD_SEED, e.owner.pubkey().as_ref(), e.mint.as_ref()], &tellslip::id()).0
}

fn guard(e: &Env) -> Option<Guard> {
    let acc = e.svm.get_account(&guard_key(e))?;
    if acc.data.is_empty() {
        return None;
    }
    Guard::try_deserialize(&mut acc.data.as_slice()).ok()
}

fn config(e: &Env) -> Config {
    Config::try_deserialize(&mut e.svm.get_account(&e.config).unwrap().data.as_slice()).unwrap()
}

fn watched_metas(e: &Env) -> Vec<AccountMeta> {
    e.watched.iter().map(|(k, _, _)| AccountMeta::new_readonly(*k, false)).collect()
}

fn limits() -> Limits {
    Limits {
        min_pool_quote: [50 * SOL, 0],
        max_guard_quote: [2 * SOL, 0],
        global_cap_quote: [5 * SOL, 0],
        owner_reserve_bps: 100,
        hold_slots: 50,
        keeper_window_slots: 75,
    }
}

// ---------- setup ----------

fn setup() -> Env {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/tellslip.so"));
    svm.add_program(tellslip::id(), bytes).unwrap();
    let admin = Keypair::new();
    // Make `admin` the upgrade authority, as a real deploy would.
    let pd = Pubkey::find_program_address(&[tellslip::id().as_ref()], &anchor_lang::solana_program::bpf_loader_upgradeable::ID).0;
    let mut acc = svm.get_account(&pd).unwrap();
    acc.data[12] = 1;
    acc.data[13..45].copy_from_slice(admin.pubkey().as_ref());
    svm.set_account(pd, acc).unwrap();

    let (keeper, owner) = (Keypair::new(), Keypair::new());
    for k in [&admin, &keeper, &owner] {
        svm.airdrop(&k.pubkey(), 10 * SOL).unwrap();
    }
    let (mint, quote_mint, pool, lp_mint, base_vault, quote_vault) = (
        Pubkey::new_unique(), Pubkey::new_unique(), Pubkey::new_unique(),
        Pubkey::new_unique(), Pubkey::new_unique(), Pubkey::new_unique(),
    );
    let config = Pubkey::find_program_address(&[CONFIG_SEED], &tellslip::id()).0;
    let watch = Pubkey::find_program_address(&[WATCH_SEED, pool.as_ref()], &tellslip::id()).0;
    let owner_ta = ata(&owner.pubkey(), &mint, &TOKEN);
    let owner_qa = ata(&owner.pubkey(), &quote_mint, &TOKEN);

    let mut e = Env {
        svm, admin, keeper, owner, config, mint, quote_mint, pool, lp_mint,
        base_vault, quote_vault, watch, owner_ta, owner_qa, watched: vec![],
    };
    let pool_auth = Pubkey::new_unique();
    put(&mut e.svm, mint, TOKEN, mint_data(1_000_000_000_000, None));
    put(&mut e.svm, quote_mint, TOKEN, mint_data(0, None));
    // 1,000,000 LP in the pool's books, 2% still circulating: 98% burned.
    put(&mut e.svm, lp_mint, TOKEN, mint_data(20_000, None));
    // Reserves: 100M tokens against 100 SOL.
    put(&mut e.svm, base_vault, TOKEN, token_data(&mint, &pool_auth, 100_000_000_000_000));
    put(&mut e.svm, quote_vault, TOKEN, token_data(&quote_mint, &pool_auth, 100 * SOL));
    put(&mut e.svm, owner_ta, TOKEN, token_data(&mint, &e.owner.pubkey(), 1_000_000_000_000));
    put(&mut e.svm, owner_qa, TOKEN, token_data(&quote_mint, &e.owner.pubkey(), 0));
    let data = pool_data(&e, 1_000_000, 0);
    put(&mut e.svm, pool, CPMM, data);
    for class in [CLASS_INSIDER, CLASS_INSIDER, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY] {
        let wallet = Keypair::new();
        let ta = Pubkey::new_unique();
        let bal = if class == CLASS_INSIDER { 10_000_000_000_000 } else { 1_000_000_000_000 };
        put(&mut e.svm, ta, TOKEN, token_data(&mint, &wallet.pubkey(), bal));
        e.watched.push((ta, wallet, class));
    }

    let args = InitConfigArgs {
        keepers: [e.keeper.pubkey(), Pubkey::default(), Pubkey::default()],
        dex_programs: [CPMM, Pubkey::default()],
        quote_mints: [quote_mint, Pubkey::default()],
        limits: limits(),
    };
    let i = ix(
        tellslip::instruction::InitConfig { args },
        tellslip::accounts::InitConfig {
            admin: e.admin.pubkey(), config, program: tellslip::id(), program_data: pd,
            system_program: system_program::ID,
        },
        vec![],
    );
    send(&mut e.svm, i, &[&e.admin.insecure_clone()]).unwrap();
    let i = ix(
        tellslip::instruction::InitWatch {},
        tellslip::accounts::InitWatch { payer: e.owner.pubkey(), config, watch, pool_state: pool, system_program: system_program::ID },
        vec![],
    );
    send(&mut e.svm, i, &[&e.owner.insecure_clone()]).unwrap();
    e
}

fn arm_ix(e: &Env, amount: u64, classes: Vec<u8>, watched: Vec<AccountMeta>) -> Instruction {
    ix(
        tellslip::instruction::Arm { amount, classes },
        tellslip::accounts::Arm {
            owner: e.owner.pubkey(), config: e.config, guard: guard_key(e), watch: e.watch,
            pool_state: e.pool, lp_mint: e.lp_mint, mint: e.mint, owner_token_account: e.owner_ta,
            quote_mint: e.quote_mint, owner_quote_account: e.owner_qa, base_vault: e.base_vault,
            quote_vault: e.quote_vault, token_program: TOKEN, quote_token_program: TOKEN,
            associated_token_program: anchor_spl::associated_token::ID, system_program: system_program::ID,
        },
        watched,
    )
}

/// Arms 1,000,000 tokens (about 0.001 SOL at these reserves).
fn arm(e: &mut Env) -> Result<(), String> {
    let classes = e.watched.iter().map(|w| w.2).collect();
    let i = arm_ix(e, 1_000_000_000_000 / 1000, classes, watched_metas(e));
    send(&mut e.svm, i, &[&e.owner.insecure_clone()])
}

fn trip_ix(e: &Env) -> Instruction {
    ix(
        tellslip::instruction::Trip {},
        tellslip::accounts::Trip { config: e.config, guard: guard_key(e), pool_state: e.pool },
        watched_metas(e),
    )
}

fn trip(e: &mut Env, signer: &Keypair) -> Result<(), String> {
    let i = trip_ix(e);
    send(&mut e.svm, i, &[signer])
}

/// The CPMM accounts never get used here: every sale in this file stops
/// before the swap. `tests/cpmm.rs` runs the real one.
fn sell_ix(e: &Env, seller: &Pubkey) -> Instruction {
    let mut extra = watched_metas(e);
    extra.push(AccountMeta::new(e.pool, false));
    ix(
        tellslip::instruction::Sell {},
        tellslip::accounts::Sell {
            seller: *seller, config: e.config, guard: guard_key(e), owner: e.owner.pubkey(), watch: e.watch,
            owner_token_account: e.owner_ta, owner_quote_account: e.owner_qa, pool_state: e.pool, dex_program: CPMM,
        },
        extra,
    )
}

fn sell(e: &mut Env, seller: &Keypair) -> Result<(), String> {
    let i = sell_ix(e, &seller.pubkey());
    send(&mut e.svm, i, &[seller])
}

fn slot(e: &mut Env, s: u64) {
    e.svm.warp_to_slot(s);
}

/// Insiders move most of their tokens out.
fn insiders_dump(e: &mut Env) {
    for i in 0..2 {
        let k = e.watched[i].0;
        set_amount(&mut e.svm, k, 1_000_000_000_000);
    }
}

// ---------- tests ----------

#[test]
fn init_config_refuses_anyone_but_the_upgrade_authority() {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/tellslip.so"));
    svm.add_program(tellslip::id(), bytes).unwrap();
    let stranger = Keypair::new();
    svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let pd = Pubkey::find_program_address(&[tellslip::id().as_ref()], &anchor_lang::solana_program::bpf_loader_upgradeable::ID).0;
    let config = Pubkey::find_program_address(&[CONFIG_SEED], &tellslip::id()).0;
    let args = InitConfigArgs {
        keepers: [stranger.pubkey(); 3],
        dex_programs: [stranger.pubkey(), Pubkey::default()],
        quote_mints: [Pubkey::new_unique(), Pubkey::default()],
        limits: limits(),
    };
    let i = ix(
        tellslip::instruction::InitConfig { args },
        tellslip::accounts::InitConfig {
            admin: stranger.pubkey(), config, program: tellslip::id(), program_data: pd, system_program: system_program::ID,
        },
        vec![],
    );
    assert_err(send(&mut svm, i, &[&stranger]), TellslipError::NotUpgradeAuthority);
}

#[test]
fn config_only_by_upgrade_authority() {
    let mut e = setup();
    // A second init fails (account exists); a stranger cannot update it.
    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    let i = ix(
        tellslip::instruction::UpdateConfig { keepers: [stranger.pubkey(); 3], limits: limits(), paused: false, new_admin: None },
        tellslip::accounts::UpdateConfig { admin: stranger.pubkey(), config: e.config },
        vec![],
    );
    assert_err(send(&mut e.svm, i, &[&stranger]), TellslipError::NotAdmin);
}

#[test]
fn arm_approves_exactly_the_amount_to_the_guard() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let g = guard(&e).unwrap();
    assert_eq!(g.amount, 1_000_000_000);
    assert_eq!(g.owner_quote_account, e.owner_qa);
    assert_eq!(g.watched.len(), 6);
    assert_eq!(g.lp_baseline, 1_000_000);
    assert_eq!(delegation(&e.svm, &e.owner_ta), (Some(guard_key(&e)), 1_000_000_000));
    assert_eq!(config(&e).armed_quote[0], g.quote_value);
}

#[test]
fn arm_refuses_what_it_should() {
    let mut e = setup();
    let classes: Vec<u8> = e.watched.iter().map(|w| w.2).collect();

    // over the beta limit per guard (10% of the pool's tokens is about 9 SOL)
    let i = arm_ix(&e, 10_000_000_000_000, classes.clone(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::OverGuardLimit);

    // the owner's own token account in the watch list
    let mut w = watched_metas(&e);
    w[0] = AccountMeta::new_readonly(e.owner_ta, false);
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), w);
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::OwnerIsWatched);

    // a watch list that does not match the classes
    let i = arm_ix(&e, 1_000_000_000, classes[..2].to_vec(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::BadWatchList);

    // less than 95% of LP burned: 10% still circulating
    put(&mut e.svm, e.lp_mint, TOKEN, mint_data(100_000, None));
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::LpNotBurned);
    put(&mut e.svm, e.lp_mint, TOKEN, mint_data(20_000, None));

    // pool below 50 SOL
    set_amount(&mut e.svm, e.quote_vault, 40 * SOL);
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::PoolTooSmall);
    set_amount(&mut e.svm, e.quote_vault, 100 * SOL);

    // swaps disabled in the pool
    let data = pool_data(&e, 1_000_000, tellslip::cpmm::STATUS_SWAP_DISABLED);
    put(&mut e.svm, e.pool, CPMM, data);
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::PoolSwapDisabled);
    let data = pool_data(&e, 1_000_000, 0);
    put(&mut e.svm, e.pool, CPMM, data);

    // a mint with a freeze authority
    put(&mut e.svm, e.mint, TOKEN, mint_data(1_000_000_000_000, Some(Pubkey::new_unique())));
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::MintNotAllowed);

    // a mint that can still mint: new supply would reach a wallet nobody watches
    let mut d = mint_data(1_000_000_000_000, None);
    d[0..4].copy_from_slice(&1u32.to_le_bytes());
    d[4..36].copy_from_slice(Pubkey::new_unique().as_ref());
    put(&mut e.svm, e.mint, TOKEN, d);
    let i = arm_ix(&e, 1_000_000_000, classes, watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::MintNotAllowed);

    assert!(guard(&e).is_none());
}

#[test]
fn arm_refuses_when_insiders_could_halve_the_price_at_once() {
    let mut e = setup();
    let classes: Vec<u8> = e.watched.iter().map(|w| w.2).collect();
    let (insider, early) = (e.watched[0].0, e.watched[2].0);

    // insiders hold 42% of the pool's tokens: one sale leaves 49.6% of the price
    set_amount(&mut e.svm, insider, 32_000_000_000_000);
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), watched_metas(&e));
    assert_err(send(&mut e.svm, i, &[&e.owner.insecure_clone()]), TellslipError::OneShotDump);
    assert!(guard(&e).is_none());

    // the same tokens with an early buyer do not count: early buyers sell apart
    set_amount(&mut e.svm, insider, 10_000_000_000_000);
    set_amount(&mut e.svm, early, 23_000_000_000_000);
    let i = arm_ix(&e, 1_000_000_000, classes.clone(), watched_metas(&e));
    send(&mut e.svm, i, &[&e.owner.insecure_clone()]).unwrap();
    assert!(guard(&e).is_some());
}

#[test]
fn arm_takes_insiders_just_under_the_one_shot_line() {
    let mut e = setup();
    let classes: Vec<u8> = e.watched.iter().map(|w| w.2).collect();
    // 41% of the pool's tokens: one sale leaves 50.3% of the price
    set_amount(&mut e.svm, e.watched[0].0, 31_000_000_000_000);
    let i = arm_ix(&e, 1_000_000_000, classes, watched_metas(&e));
    send(&mut e.svm, i, &[&e.owner.insecure_clone()]).unwrap();
    assert!(guard(&e).is_some());
}

#[test]
fn global_limit_counts_every_guard() {
    let mut e = setup();
    let mut l = limits();
    l.global_cap_quote = [1, 0];
    let admin = e.admin.insecure_clone();
    let i = ix(
        tellslip::instruction::UpdateConfig { keepers: [e.keeper.pubkey(), Pubkey::default(), Pubkey::default()], limits: l, paused: false, new_admin: None },
        tellslip::accounts::UpdateConfig { admin: admin.pubkey(), config: e.config },
        vec![],
    );
    send(&mut e.svm, i, &[&admin]).unwrap();
    assert_err(arm(&mut e), TellslipError::OverGlobalLimit);
}

#[test]
fn trip_needs_the_condition_to_hold() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let anyone = e.keeper.insecure_clone();
    slot(&mut e, 1000);
    trip(&mut e, &anyone).unwrap();
    assert_eq!(guard(&e).unwrap().condition_since, 0, "nothing moved, nothing starts");

    insiders_dump(&mut e);
    trip(&mut e, &anyone).unwrap();
    let g = guard(&e).unwrap();
    assert_eq!((g.status, g.condition_since), (STATUS_ARMED, 1000));

    // a brief transfer back clears the hold
    slot(&mut e, 1010);
    set_amount(&mut e.svm, e.watched[0].0, 10_000_000_000_000);
    set_amount(&mut e.svm, e.watched[1].0, 10_000_000_000_000);
    trip(&mut e, &anyone).unwrap();
    assert_eq!(guard(&e).unwrap().condition_since, 0);

    insiders_dump(&mut e);
    slot(&mut e, 1020);
    trip(&mut e, &anyone).unwrap();
    slot(&mut e, 1069);
    trip(&mut e, &anyone).unwrap();
    assert_eq!(guard(&e).unwrap().status, STATUS_ARMED, "49 slots is not enough");
    slot(&mut e, 1070);
    trip(&mut e, &anyone).unwrap();
    let g = guard(&e).unwrap();
    assert_eq!((g.status, g.tripped_slot), (STATUS_TRIPPED, 1070));
}

#[test]
fn the_trip_is_announced_once_when_it_happens() {
    use anchor_lang::Discriminator;
    let mut e = setup();
    arm(&mut e).unwrap();
    let k = e.keeper.insecure_clone();
    slot(&mut e, 1000);
    let i = trip_ix(&e);
    assert!(send_events(&mut e.svm, i, &[&k]).is_empty(), "nothing moved");
    insiders_dump(&mut e);
    let i = trip_ix(&e);
    assert!(send_events(&mut e.svm, i, &[&k]).is_empty(), "holding, not tripped yet");
    slot(&mut e, 1050);
    let i = trip_ix(&e);
    let events = send_events(&mut e.svm, i, &[&k]);
    assert_eq!(events.len(), 1);
    assert_eq!(&events[0][..8], tellslip::Tripped::DISCRIMINATOR);
    let mut want = Vec::new();
    want.extend_from_slice(e.owner.pubkey().as_ref());
    want.extend_from_slice(e.mint.as_ref());
    want.extend_from_slice(&1050u64.to_le_bytes());
    assert_eq!(&events[0][8..], want.as_slice());
    assert_eq!(guard(&e).unwrap().status, STATUS_TRIPPED);
}

#[test]
fn early_buyers_trip_when_two_leave() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let anyone = e.keeper.insecure_clone();
    slot(&mut e, 500);
    set_amount(&mut e.svm, e.watched[2].0, 50_000_000_000);
    trip(&mut e, &anyone).unwrap();
    assert_eq!(guard(&e).unwrap().condition_since, 0, "one exit is not enough");
    // a closed account counts as zero
    let k = e.watched[3].0;
    e.svm.set_account(k, Account { lamports: 0, data: vec![], owner: system_program::ID, executable: false, rent_epoch: 0 }).unwrap();
    trip(&mut e, &anyone).unwrap();
    assert_eq!(guard(&e).unwrap().condition_since, 500);
}

#[test]
fn trip_rejects_a_different_watch_list() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let mut i = trip_ix(&e);
    let n = i.accounts.len();
    i.accounts.truncate(n - 1);
    let k = e.keeper.insecure_clone();
    assert_err(send(&mut e.svm, i, &[&k]), TellslipError::WatchedMismatch);
}

#[test]
fn no_sale_before_the_trigger() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let k = e.keeper.insecure_clone();
    assert_err(sell(&mut e, &k), TellslipError::NotTripped);
    // tripped earlier, but the insiders bought back: still no sale
    insiders_dump(&mut e);
    slot(&mut e, 100);
    trip(&mut e, &k).unwrap();
    slot(&mut e, 150);
    trip(&mut e, &k).unwrap();
    assert_eq!(guard(&e).unwrap().status, STATUS_TRIPPED);
    set_amount(&mut e.svm, e.watched[0].0, 10_000_000_000_000);
    set_amount(&mut e.svm, e.watched[1].0, 10_000_000_000_000);
    assert_err(sell(&mut e, &k), TellslipError::NotTripped);
}

#[test]
fn keeper_window_then_anyone() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let k = e.keeper.insecure_clone();
    insiders_dump(&mut e);
    slot(&mut e, 100);
    trip(&mut e, &k).unwrap();
    slot(&mut e, 150);
    trip(&mut e, &k).unwrap();

    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), SOL).unwrap();
    assert_err(sell(&mut e, &stranger), TellslipError::KeeperWindow);
    // the keeper passes the window check and stops at the missing price data
    assert_err(sell(&mut e, &k), TellslipError::NotEnoughCheckpoints);
    // after the window anyone gets as far as the keeper
    slot(&mut e, 150 + 75);
    assert_err(sell(&mut e, &stranger), TellslipError::NotEnoughCheckpoints);
}

#[test]
fn no_sale_after_the_owner_revoked() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let k = e.keeper.insecure_clone();
    insiders_dump(&mut e);
    slot(&mut e, 100);
    trip(&mut e, &k).unwrap();
    slot(&mut e, 150);
    trip(&mut e, &k).unwrap();
    // the owner revokes in their wallet, outside Tellslip
    let mut acc = e.svm.get_account(&e.owner_ta).unwrap();
    acc.data[72..108].fill(0);
    acc.data[121..129].fill(0);
    e.svm.set_account(e.owner_ta, acc).unwrap();
    assert_err(sell(&mut e, &k), TellslipError::DelegateRevoked);
}

#[test]
fn close_guard_revokes_and_refunds() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let before = e.svm.get_balance(&e.owner.pubkey()).unwrap();
    let owner = e.owner.insecure_clone();
    let i = ix(
        tellslip::instruction::CloseGuard {},
        tellslip::accounts::CloseGuard {
            owner: owner.pubkey(), config: e.config, guard: guard_key(&e), owner_token_account: e.owner_ta, token_program: TOKEN,
        },
        vec![],
    );
    send(&mut e.svm, i, &[&owner]).unwrap();
    assert!(guard(&e).is_none());
    assert_eq!(delegation(&e.svm, &e.owner_ta), (None, 0));
    assert!(e.svm.get_balance(&e.owner.pubkey()).unwrap() > before);
    assert_eq!(config(&e).armed_quote[0], 0);
    assert_eq!(amount(&e.svm, &e.owner_ta), 1_000_000_000_000, "tokens untouched");
}

#[test]
fn close_leaves_an_approval_it_does_not_hold() {
    let close = |e: &Env| ix(
        tellslip::instruction::CloseGuard {},
        tellslip::accounts::CloseGuard {
            owner: e.owner.pubkey(), config: e.config, guard: guard_key(e), owner_token_account: e.owner_ta, token_program: TOKEN,
        },
        vec![],
    );
    // The owner revoked it themselves: closing still works.
    let mut e = setup();
    arm(&mut e).unwrap();
    let owner = e.owner.insecure_clone();
    set_delegate(&mut e.svm, e.owner_ta, None, 0);
    let i = close(&e);
    send(&mut e.svm, i, &[&owner]).unwrap();
    assert!(guard(&e).is_none());
    // The owner approved someone else since: that approval stays.
    let mut e = setup();
    arm(&mut e).unwrap();
    let owner = e.owner.insecure_clone();
    let other = Pubkey::new_unique();
    set_delegate(&mut e.svm, e.owner_ta, Some(other), 5);
    let i = close(&e);
    send(&mut e.svm, i, &[&owner]).unwrap();
    assert!(guard(&e).is_none());
    assert_eq!(delegation(&e.svm, &e.owner_ta), (Some(other), 5));
}

#[test]
fn only_the_owner_closes() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let k = e.keeper.insecure_clone();
    let i = ix(
        tellslip::instruction::CloseGuard {},
        tellslip::accounts::CloseGuard {
            owner: k.pubkey(), config: e.config, guard: guard_key(&e), owner_token_account: e.owner_ta, token_program: TOKEN,
        },
        vec![],
    );
    assert_err(send(&mut e.svm, i, &[&k]), TellslipError::GuardMismatch);
}

#[test]
fn revoke_all_closes_every_guard() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let owner = e.owner.insecure_clone();
    let i = ix(
        tellslip::instruction::RevokeAll {},
        tellslip::accounts::RevokeAll {
            owner: owner.pubkey(), config: e.config, token_program: TOKEN, token_2022_program: anchor_spl::token_2022::ID,
        },
        vec![AccountMeta::new(guard_key(&e), false), AccountMeta::new(e.owner_ta, false)],
    );
    send(&mut e.svm, i, &[&owner]).unwrap();
    assert!(guard(&e).is_none());
    assert_eq!(delegation(&e.svm, &e.owner_ta), (None, 0));
    assert_eq!(config(&e).armed_quote[0], 0);
}

#[test]
fn expire_after_30_days_by_anyone() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let k = e.keeper.insecure_clone();
    let expire = |e: &Env| ix(
        tellslip::instruction::Expire {},
        tellslip::accounts::Expire { config: e.config, guard: guard_key(e), owner: e.owner.pubkey() },
        vec![],
    );
    let i = expire(&e);
    assert_err(send(&mut e.svm, i, &[&k]), TellslipError::NotExpired);

    let mut clock: Clock = e.svm.get_sysvar();
    clock.unix_timestamp += GUARD_LIFETIME_SECS;
    e.svm.set_sysvar(&clock);
    // an expired guard neither trips nor sells
    insiders_dump(&mut e);
    assert_err(trip(&mut e, &k), TellslipError::Expired);
    let i = expire(&e);
    send(&mut e.svm, i, &[&k]).unwrap();
    assert!(guard(&e).is_none());
    assert_eq!(config(&e).armed_quote[0], 0);
}

#[test]
fn extend_refreshes_but_not_after_a_trip() {
    let mut e = setup();
    arm(&mut e).unwrap();
    let owner = e.owner.insecure_clone();
    let classes: Vec<u8> = e.watched.iter().map(|w| w.2).collect();
    let extend = |e: &Env, classes: Vec<u8>| ix(
        tellslip::instruction::Extend { classes },
        tellslip::accounts::Extend { owner: e.owner.pubkey(), guard: guard_key(e), pool_state: e.pool },
        watched_metas(e),
    );
    // insiders bought more: new baselines take it in
    set_amount(&mut e.svm, e.watched[0].0, 20_000_000_000_000);
    let i = extend(&e, classes.clone());
    send(&mut e.svm, i, &[&owner]).unwrap();
    assert_eq!(guard(&e).unwrap().watched[0].baseline, 20_000_000_000_000);
    // the LP baseline is read again from the pool
    let before = guard(&e).unwrap().lp_baseline;
    assert!(before > 0);
    let d = pool_data(&e, before / 2, 0);
    put(&mut e.svm, e.pool, CPMM, d);
    let i = extend(&e, classes.clone());
    send(&mut e.svm, i, &[&owner]).unwrap();
    assert_eq!(guard(&e).unwrap().lp_baseline, before / 2);

    insiders_dump(&mut e);
    let k = e.keeper.insecure_clone();
    slot(&mut e, 100);
    trip(&mut e, &k).unwrap();
    slot(&mut e, 150);
    trip(&mut e, &k).unwrap();
    let i = extend(&e, classes);
    assert_err(send(&mut e.svm, i, &[&owner]), TellslipError::AlreadyTripped);
}

#[test]
fn observe_writes_one_checkpoint_per_slot() {
    let mut e = setup();
    let k = e.keeper.insecure_clone();
    let observe = |e: &Env| ix(
        tellslip::instruction::Observe {},
        tellslip::accounts::Observe { watch: e.watch, pool_state: e.pool, base_vault: e.base_vault, quote_vault: e.quote_vault },
        vec![],
    );
    // The first checkpoint is written whatever the slot.
    let mut first = setup();
    let mut clock = first.svm.get_sysvar::<Clock>();
    clock.slot = 0;
    first.svm.set_sysvar(&clock);
    let fk = first.keeper.insecure_clone();
    let i = observe(&first);
    send(&mut first.svm, i, &[&fk]).unwrap();
    let w = Watch::try_deserialize(&mut first.svm.get_account(&first.watch).unwrap().data.as_slice()).unwrap();
    assert_eq!((w.count, w.checkpoints[0].slot), (1, 0));

    slot(&mut e, 10);
    let i = observe(&e);
    send(&mut e.svm, i, &[&k]).unwrap();
    let i = observe(&e);
    send(&mut e.svm, i, &[&k]).unwrap();
    slot(&mut e, 11);
    let i = observe(&e);
    send(&mut e.svm, i, &[&k]).unwrap();
    let w = Watch::try_deserialize(&mut e.svm.get_account(&e.watch).unwrap().data.as_slice()).unwrap();
    assert_eq!(w.count, 2);
    assert_eq!(w.checkpoints[0], Checkpoint { slot: 10, base: 100_000_000_000_000, quote: 100 * SOL });
}
