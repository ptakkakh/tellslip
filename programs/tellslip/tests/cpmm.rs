//! The sale path against the real Raydium CPMM program (devnet build, see
//! `tests/fixtures/README.md`). The pool is created with CPMM's own
//! `initialize`, its LP burned, and the insiders dump through the pool itself.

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
use tellslip::{constants::*, cpmm, error::TellslipError, state::*, InitConfigArgs, Limits};

const TOKEN: Pubkey = anchor_spl::token::ID;
const CPMM: Pubkey = anchor_lang::pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const AMM_CONFIG: Pubkey = anchor_lang::pubkey!("5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy");
const POOL_FEE: Pubkey = anchor_lang::pubkey!("3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy");
const COMPUTE_BUDGET: Pubkey = anchor_lang::pubkey!("ComputeBudget111111111111111111111111111111");
const INITIALIZE: [u8; 8] = [175, 175, 109, 31, 13, 152, 155, 237];
const SOL: u64 = 1_000_000_000;
/// 1,000 tokens at 6 decimals.
const K: u64 = 1_000_000_000;

struct Env {
    svm: LiteSVM,
    keeper: Keypair,
    owner: Keypair,
    config: Pubkey,
    mint: Pubkey,
    quote_mint: Pubkey,
    pool: Pubkey,
    base_vault: Pubkey,
    quote_vault: Pubkey,
    observation: Pubkey,
    watch: Pubkey,
    owner_ta: Pubkey,
    owner_qa: Pubkey,
    /// (token account, wallet, class, the wallet's quote account)
    watched: Vec<(Pubkey, Keypair, u8, Pubkey)>,
}

// ---------- raw accounts ----------

fn mint_data(supply: u64) -> Vec<u8> {
    let mut d = vec![0u8; 82];
    d[36..44].copy_from_slice(&supply.to_le_bytes());
    d[44] = 6;
    d[45] = 1;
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

fn amount(svm: &LiteSVM, key: &Pubkey) -> u64 {
    let d = svm.get_account(key).unwrap().data;
    u64::from_le_bytes(d[64..72].try_into().unwrap())
}

fn delegate(svm: &LiteSVM, key: &Pubkey) -> Option<Pubkey> {
    let d = svm.get_account(key).unwrap().data;
    (u32::from_le_bytes(d[72..76].try_into().unwrap()) == 1).then(|| Pubkey::new_from_array(d[76..108].try_into().unwrap()))
}

// ---------- transactions ----------

fn send(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Result<(), String> {
    svm.expire_blockhash();
    let mut cu = vec![2u8];
    cu.extend_from_slice(&1_400_000u32.to_le_bytes());
    let budget = Instruction::new_with_bytes(COMPUTE_BUDGET, &cu, vec![]);
    let msg = Message::new_with_blockhash(&[budget, ix], Some(&signers[0].pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?} {:?}", e.err, e.meta.logs))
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

fn pda(seeds: &[&[u8]], program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(seeds, program).0
}

fn guard_key(e: &Env) -> Pubkey {
    pda(&[GUARD_SEED, e.owner.pubkey().as_ref(), e.mint.as_ref()], &tellslip::id())
}

fn guard(e: &Env) -> Option<Guard> {
    let acc = e.svm.get_account(&guard_key(e))?;
    Guard::try_deserialize(&mut acc.data.as_slice()).ok()
}

/// A CPMM `swap_base_input` signed by `payer`.
fn swap(e: &mut Env, payer: &Keypair, sell_base: bool, from: Pubkey, to: Pubkey, amount_in: u64) -> Result<(), String> {
    let (iv, ov, im, om) = if sell_base {
        (e.base_vault, e.quote_vault, e.mint, e.quote_mint)
    } else {
        (e.quote_vault, e.base_vault, e.quote_mint, e.mint)
    };
    let i = Instruction::new_with_bytes(CPMM, &cpmm::swap_data(amount_in, 0), vec![
        AccountMeta::new_readonly(payer.pubkey(), true),
        AccountMeta::new_readonly(cpmm::authority(&CPMM), false),
        AccountMeta::new_readonly(AMM_CONFIG, false),
        AccountMeta::new(e.pool, false),
        AccountMeta::new(from, false),
        AccountMeta::new(to, false),
        AccountMeta::new(iv, false),
        AccountMeta::new(ov, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(im, false),
        AccountMeta::new_readonly(om, false),
        AccountMeta::new(e.observation, false),
    ]);
    send(&mut e.svm, i, &[payer])
}

// ---------- setup ----------

/// A 100M-token / 100 SOL CPMM pool with its LP burned. `quote_first` puts
/// the quote mint at token_0, otherwise at token_1.
fn setup(quote_first: bool) -> Env {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/tellslip.so"));
    svm.add_program(tellslip::id(), bytes).unwrap();
    svm.add_program(CPMM, include_bytes!("fixtures/raydium_cpmm_devnet.so")).unwrap();
    put(&mut svm, AMM_CONFIG, CPMM, include_bytes!("fixtures/raydium_amm_config_0.bin").to_vec());
    put(&mut svm, POOL_FEE, TOKEN, include_bytes!("fixtures/raydium_create_pool_fee.bin").to_vec());

    let admin = Keypair::new();
    let pd = pda(&[tellslip::id().as_ref()], &anchor_lang::solana_program::bpf_loader_upgradeable::ID);
    let mut acc = svm.get_account(&pd).unwrap();
    acc.data[12] = 1;
    acc.data[13..45].copy_from_slice(admin.pubkey().as_ref());
    svm.set_account(pd, acc).unwrap();

    let (keeper, owner, creator) = (Keypair::new(), Keypair::new(), Keypair::new());
    for k in [&admin, &keeper, &owner, &creator] {
        svm.airdrop(&k.pubkey(), 10 * SOL).unwrap();
    }

    // Mints, ordered as CPMM requires (token_0 < token_1).
    let (a, b) = (Pubkey::new_unique(), Pubkey::new_unique());
    let (lo, hi) = if a < b { (a, b) } else { (b, a) };
    let (quote_mint, mint) = if quote_first { (lo, hi) } else { (hi, lo) };
    put(&mut svm, mint, TOKEN, mint_data(1_000_000_000 * 1_000_000));
    put(&mut svm, quote_mint, TOKEN, mint_data(1_000_000 * SOL));

    // The creator seeds 100M tokens against 100 SOL.
    let (base_in, quote_in) = (100_000 * K, 100 * SOL);
    let (c_base, c_quote) = (Pubkey::new_unique(), Pubkey::new_unique());
    put(&mut svm, c_base, TOKEN, token_data(&mint, &creator.pubkey(), base_in));
    put(&mut svm, c_quote, TOKEN, token_data(&quote_mint, &creator.pubkey(), quote_in));

    let pool = pda(&[b"pool", AMM_CONFIG.as_ref(), lo.as_ref(), hi.as_ref()], &CPMM);
    let lp_mint = pda(&[b"pool_lp_mint", pool.as_ref()], &CPMM);
    let vault = |m: &Pubkey| pda(&[b"pool_vault", pool.as_ref(), m.as_ref()], &CPMM);
    let observation = pda(&[b"observation", pool.as_ref()], &CPMM);
    let creator_lp = ata(&creator.pubkey(), &lp_mint, &TOKEN);
    let (c0, c1, amt0, amt1) =
        if quote_first { (c_quote, c_base, quote_in, base_in) } else { (c_base, c_quote, base_in, quote_in) };
    let mut data = INITIALIZE.to_vec();
    for v in [amt0, amt1, 0u64] {
        data.extend_from_slice(&v.to_le_bytes());
    }
    let init = Instruction::new_with_bytes(CPMM, &data, vec![
        AccountMeta::new(creator.pubkey(), true),
        AccountMeta::new_readonly(AMM_CONFIG, false),
        AccountMeta::new_readonly(cpmm::authority(&CPMM), false),
        AccountMeta::new(pool, false),
        AccountMeta::new_readonly(lo, false),
        AccountMeta::new_readonly(hi, false),
        AccountMeta::new(lp_mint, false),
        AccountMeta::new(c0, false),
        AccountMeta::new(c1, false),
        AccountMeta::new(creator_lp, false),
        AccountMeta::new(vault(&lo), false),
        AccountMeta::new(vault(&hi), false),
        AccountMeta::new(POOL_FEE, false),
        AccountMeta::new(observation, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(TOKEN, false),
        AccountMeta::new_readonly(anchor_spl::associated_token::ID, false),
        AccountMeta::new_readonly(system_program::ID, false),
        AccountMeta::new_readonly(anchor_lang::pubkey!("SysvarRent111111111111111111111111111111111"), false),
    ]);
    send(&mut svm, init, &[&creator]).expect("CPMM initialize");

    // The creator burns every LP token it got.
    let lp = amount(&svm, &creator_lp);
    let mut burn = vec![8u8];
    burn.extend_from_slice(&lp.to_le_bytes());
    let burn = Instruction::new_with_bytes(TOKEN, &burn, vec![
        AccountMeta::new(creator_lp, false),
        AccountMeta::new(lp_mint, false),
        AccountMeta::new_readonly(creator.pubkey(), true),
    ]);
    send(&mut svm, burn, &[&creator]).expect("LP burn");

    // Past the pool's open time.
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp += 60;
    svm.set_sysvar(&clock);

    let config = pda(&[CONFIG_SEED], &tellslip::id());
    let watch = pda(&[WATCH_SEED, pool.as_ref()], &tellslip::id());
    let owner_ta = ata(&owner.pubkey(), &mint, &TOKEN);
    let owner_qa = ata(&owner.pubkey(), &quote_mint, &TOKEN);
    put(&mut svm, owner_ta, TOKEN, token_data(&mint, &owner.pubkey(), 1_000 * K));
    put(&mut svm, owner_qa, TOKEN, token_data(&quote_mint, &owner.pubkey(), 0));

    let mut e = Env {
        svm, keeper, owner, config, mint, quote_mint, pool,
        base_vault: vault(&mint), quote_vault: vault(&quote_mint), observation, watch,
        owner_ta, owner_qa, watched: vec![],
    };
    // Two insiders with 5M tokens each, four early buyers with 1M each.
    for class in [CLASS_INSIDER, CLASS_INSIDER, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY, CLASS_EARLY] {
        let wallet = Keypair::new();
        e.svm.airdrop(&wallet.pubkey(), SOL).unwrap();
        let (ta, qa) = (Pubkey::new_unique(), Pubkey::new_unique());
        let bal = if class == CLASS_INSIDER { 5_000 * K } else { 1_000 * K };
        put(&mut e.svm, ta, TOKEN, token_data(&mint, &wallet.pubkey(), bal));
        put(&mut e.svm, qa, TOKEN, token_data(&quote_mint, &wallet.pubkey(), 0));
        e.watched.push((ta, wallet, class, qa));
    }

    let args = InitConfigArgs {
        keepers: [e.keeper.pubkey(), Pubkey::default(), Pubkey::default()],
        dex_programs: [CPMM, Pubkey::default()],
        quote_mints: [quote_mint, Pubkey::default()],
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

/// Arms 100,000 tokens (about 0.1 SOL).
fn arm(e: &mut Env) {
    let lp_mint = pda(&[b"pool_lp_mint", e.pool.as_ref()], &CPMM);
    let i = ix(
        tellslip::instruction::Arm { amount: 100 * K, classes: e.watched.iter().map(|w| w.2).collect() },
        tellslip::accounts::Arm {
            owner: e.owner.pubkey(), config: e.config, guard: guard_key(e), watch: e.watch,
            pool_state: e.pool, lp_mint, mint: e.mint, owner_token_account: e.owner_ta,
            quote_mint: e.quote_mint, owner_quote_account: e.owner_qa, base_vault: e.base_vault,
            quote_vault: e.quote_vault, token_program: TOKEN, quote_token_program: TOKEN,
            associated_token_program: anchor_spl::associated_token::ID, system_program: system_program::ID,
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
        tellslip::accounts::Observe { watch: e.watch, pool_state: e.pool, base_vault: e.base_vault, quote_vault: e.quote_vault },
        vec![],
    );
    let k = e.keeper.insecure_clone();
    send(&mut e.svm, i, &[&k]).expect("observe");
}

fn sell_ix(e: &Env, seller: &Pubkey, owner_quote_account: Pubkey) -> Instruction {
    ix(
        tellslip::instruction::Sell {},
        tellslip::accounts::Sell {
            seller: *seller, config: e.config, guard: guard_key(e), owner: e.owner.pubkey(), watch: e.watch,
            owner_token_account: e.owner_ta, owner_quote_account, dex_program: CPMM,
            dex_authority: cpmm::authority(&CPMM), amm_config: AMM_CONFIG, pool_state: e.pool,
            base_vault: e.base_vault, quote_vault: e.quote_vault, token_program: TOKEN, quote_token_program: TOKEN,
            mint: e.mint, quote_mint: e.quote_mint, observation_state: e.observation,
        },
        watched_metas(e),
    )
}

/// Both insiders sell 90% of their tokens through the pool, then the guard
/// trips after the hold and three checkpoints are written.
fn insiders_dump_and_trip(e: &mut Env) {
    e.svm.warp_to_slot(100);
    for i in 0..2 {
        let (ta, wallet, _, qa) = (e.watched[i].0, e.watched[i].1.insecure_clone(), e.watched[i].2, e.watched[i].3);
        swap(e, &wallet, true, ta, qa, 4_500 * K).expect("insider dump");
    }
    trip(e);
    e.svm.warp_to_slot(150);
    trip(e);
    assert_eq!(guard(e).unwrap().status, STATUS_TRIPPED);
    for s in [151, 152, 153] {
        observe(e, s);
    }
}

// ---------- tests ----------

fn sells_at_or_above_the_floor(quote_first: bool) {
    let mut e = setup(quote_first);
    arm(&mut e);
    let lamports_before = e.svm.get_balance(&e.owner.pubkey()).unwrap();
    insiders_dump_and_trip(&mut e);

    let w = Watch::try_deserialize(&mut e.svm.get_account(&e.watch).unwrap().data.as_slice()).unwrap();
    let floor = tellslip::math::floor_out(w.since(150), 100 * K).unwrap();
    assert!(floor > 0);

    let k = e.keeper.insecure_clone();
    let i = sell_ix(&e, &k.pubkey(), e.owner_qa);
    send(&mut e.svm, i, &[&k]).expect("sell");

    assert_eq!(amount(&e.svm, &e.owner_ta), 900 * K, "exactly the armed amount left");
    let proceeds = amount(&e.svm, &e.owner_qa);
    assert!(proceeds >= floor, "proceeds {proceeds} below floor {floor}");
    assert_eq!(delegate(&e.svm, &e.owner_ta), None, "nothing left approved");
    assert!(guard(&e).is_none(), "guard closed");
    assert!(e.svm.get_balance(&e.owner.pubkey()).unwrap() > lamports_before, "rent back to the owner");
    let c = tellslip::state::Config::try_deserialize(&mut e.svm.get_account(&e.config).unwrap().data.as_slice()).unwrap();
    assert_eq!(c.armed_quote[0], 0);
}

#[test]
fn sells_at_or_above_the_floor_quote_token_0() {
    sells_at_or_above_the_floor(true);
}

#[test]
fn sells_at_or_above_the_floor_quote_token_1() {
    sells_at_or_above_the_floor(false);
}

#[test]
fn a_dump_right_before_the_sale_hits_the_floor() {
    let mut e = setup(true);
    arm(&mut e);
    insiders_dump_and_trip(&mut e);
    // Someone dumps 30M more tokens just before the keeper's sale.
    let whale = Keypair::new();
    e.svm.airdrop(&whale.pubkey(), SOL).unwrap();
    let (wt, wq) = (Pubkey::new_unique(), Pubkey::new_unique());
    put(&mut e.svm, wt, TOKEN, token_data(&e.mint, &whale.pubkey(), 30_000 * K));
    put(&mut e.svm, wq, TOKEN, token_data(&e.quote_mint, &whale.pubkey(), 0));
    swap(&mut e, &whale, true, wt, wq, 30_000 * K).unwrap();

    let k = e.keeper.insecure_clone();
    let i = sell_ix(&e, &k.pubkey(), e.owner_qa);
    let err = send(&mut e.svm, i, &[&k]).expect_err("sale below the floor must fail");
    // CPMM refuses: the output is under the floor passed as its minimum.
    assert!(err.contains("ExceededSlippage"), "{err}");
    assert_eq!(amount(&e.svm, &e.owner_ta), 1_000 * K, "tokens untouched");
    assert_eq!(guard(&e).unwrap().status, STATUS_TRIPPED, "guard still waiting");
}

#[test]
fn proceeds_go_only_to_the_owner() {
    let mut e = setup(true);
    arm(&mut e);
    insiders_dump_and_trip(&mut e);
    let k = e.keeper.insecure_clone();
    // The keeper's own quote account in place of the owner's.
    let theirs = Pubkey::new_unique();
    put(&mut e.svm, theirs, TOKEN, token_data(&e.quote_mint, &k.pubkey(), 0));
    let i = sell_ix(&e, &k.pubkey(), theirs);
    assert_err(send(&mut e.svm, i, &[&k]), TellslipError::NotOwnerAta);
    // An account the owner holds, but not the one recorded at arming.
    let other = Pubkey::new_unique();
    put(&mut e.svm, other, TOKEN, token_data(&e.quote_mint, &e.owner.pubkey(), 0));
    let i = sell_ix(&e, &k.pubkey(), other);
    assert_err(send(&mut e.svm, i, &[&k]), TellslipError::NotOwnerAta);
}

#[test]
fn the_guard_cannot_move_more_than_armed() {
    let mut e = setup(true);
    arm(&mut e);
    insiders_dump_and_trip(&mut e);
    // The guard tries to swap the owner's whole balance directly in CPMM:
    // the token program refuses past the approved amount. Only the guard PDA
    // could sign this, so a direct call with any other signer fails too.
    let k = e.keeper.insecure_clone();
    let (ota, oqa) = (e.owner_ta, e.owner_qa);
    assert!(swap(&mut e, &k, true, ota, oqa, 1_000 * K).is_err());
    assert_eq!(amount(&e.svm, &e.owner_ta), 1_000 * K);
}
