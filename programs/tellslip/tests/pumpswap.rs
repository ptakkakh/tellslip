//! The sale path against the real PumpSwap program (devnet build, see
//! `tests/fixtures/README.md`). The pool is created with PumpSwap's own
//! `create_pool`, its LP burned, and the insiders dump through the pool.
//! The sell accounts follow `@pump-fun/pump-swap-sdk` 2.2.0
//! (`sellInstructionsNoPool`), with the guard as the trader.

mod common;

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{instruction::{AccountMeta, Instruction}, system_program},
    AccountDeserialize,
};
use anchor_spl::associated_token::get_associated_token_address_with_program_id as ata;
use common::*;
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_signer::Signer;
use tellslip::{constants::*, error::TellslipError, pumpswap, state::*, InitConfigArgs, Limits};

const PUMP_AMM: Pubkey = anchor_lang::pubkey!("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
const PUMP_FEES: Pubkey = anchor_lang::pubkey!("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
const GLOBAL_CONFIG: Pubkey = anchor_lang::pubkey!("ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw");
const CREATE_POOL: [u8; 8] = [233, 146, 209, 142, 207, 104, 64, 188];
/// 1,000 tokens at 6 decimals.
const K: u64 = 1_000_000_000;

struct Env {
    svm: LiteSVM,
    keeper: Keypair,
    owner: Keypair,
    config: Pubkey,
    mint: Pubkey,
    pool: Pubkey,
    coin_creator: Pubkey,
    watch: Pubkey,
    owner_ta: Pubkey,
    owner_qa: Pubkey,
    /// (token account, wallet, class, the wallet's wSOL account)
    watched: Vec<(Pubkey, Keypair, u8, Pubkey)>,
}

fn global_key(at: usize) -> Pubkey {
    let d = include_bytes!("fixtures/pump_global_config.bin");
    Pubkey::new_from_array(d[at..at + 32].try_into().unwrap())
}

/// First protocol fee recipient and first buyback fee recipient in the config.
fn protocol_fee_recipient() -> Pubkey {
    global_key(57)
}

fn buyback_fee_recipient() -> Pubkey {
    global_key(643)
}

fn guard_key(e: &Env) -> Pubkey {
    pda(&[GUARD_SEED, e.owner.pubkey().as_ref(), e.mint.as_ref()], &tellslip::id())
}

fn guard(e: &Env) -> Option<Guard> {
    let acc = e.svm.get_account(&guard_key(e))?;
    Guard::try_deserialize(&mut acc.data.as_slice()).ok()
}

/// PumpSwap `sell` accounts for `user` selling from `base_ta` into `quote_ta`.
fn sell_accounts(e: &Env, user: Pubkey, user_writable: bool, base_ta: Pubkey, quote_ta: Pubkey) -> Vec<AccountMeta> {
    let fee = protocol_fee_recipient();
    let buyback = buyback_fee_recipient();
    let vault_auth = pda(&[b"creator_vault", e.coin_creator.as_ref()], &PUMP_AMM);
    let user_meta = if user_writable { AccountMeta::new(user, false) } else { AccountMeta::new_readonly(user, false) };
    let mut metas = vec![
        AccountMeta::new(e.pool, false),
        user_meta,
        AccountMeta::new_readonly(GLOBAL_CONFIG, false),
        AccountMeta::new_readonly(e.mint, false),
        AccountMeta::new_readonly(WSOL, false),
        AccountMeta::new(base_ta, false),
        AccountMeta::new(quote_ta, false),
        AccountMeta::new(ata(&e.pool, &e.mint, &TOKEN), false),
        AccountMeta::new(ata(&e.pool, &WSOL, &TOKEN), false),
        AccountMeta::new_readonly(fee, false),
        AccountMeta::new(ata(&fee, &WSOL, &TOKEN), false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(system_program::ID, false),
        AccountMeta::new_readonly(ATA_PROGRAM, false),
        AccountMeta::new_readonly(pda(&[b"__event_authority"], &PUMP_AMM), false),
        AccountMeta::new_readonly(PUMP_AMM, false),
        AccountMeta::new(ata(&vault_auth, &WSOL, &TOKEN), false),
        AccountMeta::new_readonly(vault_auth, false),
        AccountMeta::new_readonly(pda(&[b"fee_config", PUMP_AMM.as_ref()], &PUMP_FEES), false),
        AccountMeta::new_readonly(PUMP_FEES, false),
    ];
    // The SDK adds pool-v2 only for coins with a coin creator.
    if e.coin_creator != Pubkey::default() {
        metas.push(AccountMeta::new_readonly(pda(&[b"pool-v2", e.mint.as_ref()], &PUMP_AMM), false));
    }
    metas.push(AccountMeta::new_readonly(buyback, false));
    metas.push(AccountMeta::new(ata(&buyback, &WSOL, &TOKEN), false));
    metas
}

/// A wallet selling its own tokens straight into PumpSwap.
fn pump_sell(e: &mut Env, wallet: &Keypair, base_ta: Pubkey, quote_ta: Pubkey, amount_in: u64) -> Result<(), String> {
    let mut metas = sell_accounts(e, wallet.pubkey(), true, base_ta, quote_ta);
    metas[1] = AccountMeta::new(wallet.pubkey(), true);
    let i = Instruction::new_with_bytes(PUMP_AMM, &pumpswap::sell_data(amount_in, 0), metas);
    send(&mut e.svm, i, &[wallet])
}

/// A 100M-token / 100 SOL PumpSwap pool with its LP burned.
fn setup() -> Env {
    let mut svm = LiteSVM::new();
    let admin = Keypair::new();
    let pd = load_tellslip(&mut svm, &admin.pubkey());
    svm.add_program(PUMP_AMM, include_bytes!("fixtures/pump_amm_devnet.so")).unwrap();
    svm.add_program(PUMP_FEES, include_bytes!("fixtures/pump_fees_devnet.so")).unwrap();
    put(&mut svm, GLOBAL_CONFIG, PUMP_AMM, include_bytes!("fixtures/pump_global_config.bin").to_vec());
    let fee_config = pda(&[b"fee_config", PUMP_AMM.as_ref()], &PUMP_FEES);
    put(&mut svm, fee_config, PUMP_FEES, include_bytes!("fixtures/pump_fee_config.bin").to_vec());

    let (keeper, owner, creator) = (Keypair::new(), Keypair::new(), Keypair::new());
    for k in [&admin, &keeper, &owner, &creator] {
        svm.airdrop(&k.pubkey(), 10 * SOL).unwrap();
    }
    let mint = Pubkey::new_unique();
    put(&mut svm, mint, TOKEN, mint_data(1_000_000_000 * 1_000_000, 6));
    put(&mut svm, WSOL, TOKEN, mint_data(1_000_000 * SOL, 9));

    // Fee accounts the sale pays into, as they exist on chain. A pool made
    // outside pump.fun has no coin creator (graduated coins have one, and
    // their sells add the pool-v2 account).
    let coin_creator = Pubkey::default();
    for who in [protocol_fee_recipient(), buyback_fee_recipient()] {
        put_wsol(&mut svm, ata(&who, &WSOL, &TOKEN), &who, 0);
    }

    // The creator seeds 100M tokens against 100 SOL.
    let (c_base, c_quote) = (ata(&creator.pubkey(), &mint, &TOKEN), ata(&creator.pubkey(), &WSOL, &TOKEN));
    put(&mut svm, c_base, TOKEN, token_data(&mint, &creator.pubkey(), 100_000 * K));
    put_wsol(&mut svm, c_quote, &creator.pubkey(), 100 * SOL);
    let index = 0u16;
    let pool = pda(&[b"pool", &index.to_le_bytes(), creator.pubkey().as_ref(), mint.as_ref(), WSOL.as_ref()], &PUMP_AMM);
    let lp_mint = pda(&[b"pool_lp_mint", pool.as_ref()], &PUMP_AMM);
    let creator_lp = ata(&creator.pubkey(), &lp_mint, &TOKEN_2022);
    let mut data = CREATE_POOL.to_vec();
    data.extend_from_slice(&index.to_le_bytes());
    data.extend_from_slice(&(100_000 * K).to_le_bytes());
    data.extend_from_slice(&(100 * SOL).to_le_bytes());
    data.extend_from_slice(coin_creator.as_ref());
    data.push(0); // is_mayhem_mode
    data.push(0); // is_cashback_coin
    data.extend_from_slice(&0u64.to_le_bytes()); // creator_fee_bps
    data.push(0); // can_edit_creator_fee
    data.push(0); // is_holder_reward
    let create = Instruction::new_with_bytes(PUMP_AMM, &data, vec![
        AccountMeta::new(pool, false),
        AccountMeta::new_readonly(GLOBAL_CONFIG, false),
        AccountMeta::new(creator.pubkey(), true),
        AccountMeta::new_readonly(mint, false),
        AccountMeta::new_readonly(WSOL, false),
        AccountMeta::new(lp_mint, false),
        AccountMeta::new(c_base, false),
        AccountMeta::new(c_quote, false),
        AccountMeta::new(creator_lp, false),
        AccountMeta::new(ata(&pool, &mint, &TOKEN), false),
        AccountMeta::new(ata(&pool, &WSOL, &TOKEN), false),
        AccountMeta::new_readonly(system_program::ID, false),
        AccountMeta::new_readonly(TOKEN_2022, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(ATA_PROGRAM, false),
        AccountMeta::new_readonly(pda(&[b"__event_authority"], &PUMP_AMM), false),
        AccountMeta::new_readonly(PUMP_AMM, false),
    ]);
    send(&mut svm, create, &[&creator]).expect("PumpSwap create_pool");

    // The creator burns every LP token it got.
    let lp = amount(&svm, &creator_lp);
    let mut burn = vec![8u8];
    burn.extend_from_slice(&lp.to_le_bytes());
    let burn = Instruction::new_with_bytes(TOKEN_2022, &burn, vec![
        AccountMeta::new(creator_lp, false),
        AccountMeta::new(lp_mint, false),
        AccountMeta::new_readonly(creator.pubkey(), true),
    ]);
    send(&mut svm, burn, &[&creator]).expect("LP burn");

    let config = pda(&[CONFIG_SEED], &tellslip::id());
    let watch = pda(&[WATCH_SEED, pool.as_ref()], &tellslip::id());
    let owner_ta = ata(&owner.pubkey(), &mint, &TOKEN);
    let owner_qa = ata(&owner.pubkey(), &WSOL, &TOKEN);
    put(&mut svm, owner_ta, TOKEN, token_data(&mint, &owner.pubkey(), 1_000 * K));
    put_wsol(&mut svm, owner_qa, &owner.pubkey(), 0);

    // The pool records its own coin creator; the creator vault follows it.
    let coin_creator = Pubkey::new_from_array(svm.get_account(&pool).unwrap().data[211..243].try_into().unwrap());
    let vault_auth = pda(&[b"creator_vault", coin_creator.as_ref()], &PUMP_AMM);
    put_wsol(&mut svm, ata(&vault_auth, &WSOL, &TOKEN), &vault_auth, 0);

    let mut e = Env { svm, keeper, owner, config, mint, pool, coin_creator, watch, owner_ta, owner_qa, watched: vec![] };
    for class in [CLASS_INSIDER, CLASS_INSIDER, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY] {
        let wallet = Keypair::new();
        e.svm.airdrop(&wallet.pubkey(), SOL).unwrap();
        let (ta, qa) = (ata(&wallet.pubkey(), &mint, &TOKEN), ata(&wallet.pubkey(), &WSOL, &TOKEN));
        let bal = if class == CLASS_INSIDER { 5_000 * K } else { 1_000 * K };
        put(&mut e.svm, ta, TOKEN, token_data(&mint, &wallet.pubkey(), bal));
        put_wsol(&mut e.svm, qa, &wallet.pubkey(), 0);
        e.watched.push((ta, wallet, class, qa));
    }

    let args = InitConfigArgs {
        keepers: [e.keeper.pubkey(), Pubkey::default(), Pubkey::default()],
        dex_programs: [PUMP_AMM, Pubkey::default()],
        quote_mints: [WSOL, Pubkey::default()],
        limits: Limits {
            min_pool_quote: [50 * SOL, 0],
            max_guard_quote: [2 * SOL, 0],
            global_cap_quote: [5 * SOL, 0],
            owner_reserve_bps: 100,
            hold_slots: 50,
            keeper_window_slots: 75,
        },
    };
    let i = ix(
        tellslip::instruction::InitConfig { args },
        tellslip::accounts::InitConfig {
            admin: admin.pubkey(), config, program: tellslip::id(), program_data: pd, system_program: system_program::ID,
        },
        vec![],
    );
    send(&mut e.svm, i, &[&admin]).unwrap();
    let i = ix(
        tellslip::instruction::InitWatch {},
        tellslip::accounts::InitWatch { payer: e.keeper.pubkey(), config, watch, pool_state: pool, system_program: system_program::ID },
        vec![],
    );
    let k = e.keeper.insecure_clone();
    send(&mut e.svm, i, &[&k]).unwrap();
    e
}

fn watched_metas(e: &Env) -> Vec<AccountMeta> {
    e.watched.iter().map(|w| AccountMeta::new_readonly(w.0, false)).collect()
}

fn arm(e: &mut Env) {
    let lp_mint = pda(&[b"pool_lp_mint", e.pool.as_ref()], &PUMP_AMM);
    let i = ix(
        tellslip::instruction::Arm { amount: 100 * K, classes: e.watched.iter().map(|w| w.2).collect() },
        tellslip::accounts::Arm {
            owner: e.owner.pubkey(), config: e.config, guard: guard_key(e), watch: e.watch,
            pool_state: e.pool, lp_mint, mint: e.mint, owner_token_account: e.owner_ta,
            quote_mint: WSOL, owner_quote_account: e.owner_qa, base_vault: ata(&e.pool, &e.mint, &TOKEN),
            quote_vault: ata(&e.pool, &WSOL, &TOKEN), token_program: TOKEN, quote_token_program: TOKEN,
            associated_token_program: ATA_PROGRAM, system_program: system_program::ID,
        },
        watched_metas(e),
    );
    let o = e.owner.insecure_clone();
    send(&mut e.svm, i, &[&o]).expect("arm");
}

fn trip(e: &mut Env) {
    let i = ix(
        tellslip::instruction::Trip {},
        tellslip::accounts::Trip { config: e.config, guard: guard_key(e), pool_state: e.pool },
        watched_metas(e),
    );
    let k = e.keeper.insecure_clone();
    send(&mut e.svm, i, &[&k]).expect("trip");
}

fn observe(e: &mut Env, slot: u64) {
    e.svm.warp_to_slot(slot);
    let i = ix(
        tellslip::instruction::Observe {},
        tellslip::accounts::Observe {
            watch: e.watch, pool_state: e.pool, base_vault: ata(&e.pool, &e.mint, &TOKEN), quote_vault: ata(&e.pool, &WSOL, &TOKEN),
        },
        vec![],
    );
    let k = e.keeper.insecure_clone();
    send(&mut e.svm, i, &[&k]).expect("observe");
}

fn sell_ix(e: &Env, seller: &Pubkey) -> Instruction {
    let mut extra = watched_metas(e);
    extra.extend(sell_accounts(e, guard_key(e), true, e.owner_ta, e.owner_qa));
    ix(
        tellslip::instruction::Sell {},
        tellslip::accounts::Sell {
            seller: *seller, config: e.config, guard: guard_key(e), owner: e.owner.pubkey(), watch: e.watch,
            owner_token_account: e.owner_ta, owner_quote_account: e.owner_qa, pool_state: e.pool, dex_program: PUMP_AMM,
        },
        extra,
    )
}

fn insiders_dump_and_trip(e: &mut Env) {
    e.svm.warp_to_slot(100);
    for i in 0..2 {
        let (ta, wallet, qa) = (e.watched[i].0, e.watched[i].1.insecure_clone(), e.watched[i].3);
        pump_sell(e, &wallet, ta, qa, 4_500 * K).expect("insider dump");
    }
    trip(e);
    e.svm.warp_to_slot(150);
    trip(e);
    assert_eq!(guard(e).unwrap().status, STATUS_TRIPPED);
    for s in [151, 152, 153] {
        observe(e, s);
    }
}

#[test]
fn watch_reads_the_pumpswap_pool() {
    let e = setup();
    let w = Watch::try_deserialize(&mut e.svm.get_account(&e.watch).unwrap().data.as_slice()).unwrap();
    assert_eq!((w.dex_kind, w.base_mint, w.quote_mint), (DEX_PUMPSWAP, e.mint, WSOL));
    assert_eq!(w.base_vault, ata(&e.pool, &e.mint, &TOKEN));
    assert!(!w.quote_is_token_0);
}

#[test]
fn sells_at_or_above_the_floor() {
    let mut e = setup();
    arm(&mut e);
    insiders_dump_and_trip(&mut e);
    let w = Watch::try_deserialize(&mut e.svm.get_account(&e.watch).unwrap().data.as_slice()).unwrap();
    let floor = tellslip::math::floor_out(w.since(150), 100 * K).unwrap();

    let k = e.keeper.insecure_clone();
    let i = sell_ix(&e, &k.pubkey());
    send(&mut e.svm, i, &[&k]).expect("sell");

    assert_eq!(amount(&e.svm, &e.owner_ta), 900 * K, "exactly the armed amount left");
    let proceeds = amount(&e.svm, &e.owner_qa);
    assert!(proceeds >= floor, "proceeds {proceeds} below floor {floor}");
    assert_eq!(delegate(&e.svm, &e.owner_ta), None);
    assert!(guard(&e).is_none());
}

#[test]
fn a_dump_right_before_the_sale_hits_the_floor() {
    let mut e = setup();
    arm(&mut e);
    insiders_dump_and_trip(&mut e);
    let whale = Keypair::new();
    e.svm.airdrop(&whale.pubkey(), SOL).unwrap();
    let (wt, wq) = (ata(&whale.pubkey(), &e.mint, &TOKEN), ata(&whale.pubkey(), &WSOL, &TOKEN));
    put(&mut e.svm, wt, TOKEN, token_data(&e.mint, &whale.pubkey(), 30_000 * K));
    put_wsol(&mut e.svm, wq, &whale.pubkey(), 0);
    pump_sell(&mut e, &whale, wt, wq, 30_000 * K).unwrap();

    let k = e.keeper.insecure_clone();
    let i = sell_ix(&e, &k.pubkey());
    assert!(send(&mut e.svm, i, &[&k]).is_err(), "sale below the floor must fail");
    assert_eq!(amount(&e.svm, &e.owner_ta), 1_000 * K);
    assert_eq!(guard(&e).unwrap().status, STATUS_TRIPPED);
}

#[test]
fn proceeds_routed_elsewhere_inside_the_swap_fail() {
    let mut e = setup();
    arm(&mut e);
    insiders_dump_and_trip(&mut e);
    let k = e.keeper.insecure_clone();
    let theirs = ata(&k.pubkey(), &WSOL, &TOKEN);
    put_wsol(&mut e.svm, theirs, &k.pubkey(), 0);
    let mut extra = watched_metas(&e);
    extra.extend(sell_accounts(&e, guard_key(&e), true, e.owner_ta, theirs));
    let i = ix(
        tellslip::instruction::Sell {},
        tellslip::accounts::Sell {
            seller: k.pubkey(), config: e.config, guard: guard_key(&e), owner: e.owner.pubkey(), watch: e.watch,
            owner_token_account: e.owner_ta, owner_quote_account: e.owner_qa, pool_state: e.pool, dex_program: PUMP_AMM,
        },
        extra,
    );
    let res = send(&mut e.svm, i, &[&k]);
    assert!(res.is_err(), "routing proceeds away must fail");
    if let Err(m) = &res {
        if m.contains("Custom(60") {
            assert_err(res.clone(), TellslipError::BelowFloor);
        }
    }
    assert_eq!(amount(&e.svm, &theirs), 0);
    assert_eq!(amount(&e.svm, &e.owner_ta), 1_000 * K);
}
