// The keeper against a real validator with the Tellslip program and Raydium
// CPMM (`docker compose up -d localnet`). Skipped unless TELLSLIP_LOCALNET
// names its RPC; CI starts one and sets it.
//
//   TELLSLIP_LOCALNET=http://localhost:8899 npm run test:coverage -w @tellslip/keeper
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type KeyPairSigner, createKeyPairSignerFromBytes } from '@solana/kit';
import { CLASS_INSIDER, PUMPSWAP, WSOL } from '@tellslip/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { canary } from '../src/canary';
import { Chain, tokenAccount } from '../src/chain';
import { LEASE_AMOUNT, Practice, loadCoins } from '../src/lease';
import { CPMM_DEVNET, canMint } from '../src/practice';
import { runTicks } from '../src/loop';
import { type E2eResult, SOL, airdrop, clusterOf, dumpInsiders, e2e, ensureConfig, saveCoin } from '../src/scenario';
import { newStatus } from '../src/server';
import { newMemory, tick } from '../src/tick';

const RPC = process.env.TELLSLIP_LOCALNET;
const root = (() => {
  let dir = process.cwd();
  for (let i = 0; i < 6 && !existsSync(join(dir, 'programs')); i++) dir = join(dir, '..');
  return dir;
})();
const key = (path: string) => createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(join(root, path), 'utf8')) as number[]));
const logs: Record<string, unknown>[] = [];
const log = (l: Record<string, unknown>) => void logs.push(l);

describe.skipIf(!RPC)('on localnet', () => {
  let chain: Chain;
  let payer: KeyPairSigner;
  let keeper: KeyPairSigner;
  let run: E2eResult;
  let practice: Practice;
  let stop = false;
  let loop: Promise<void>;

  beforeAll(async () => {
    chain = new Chain(RPC!);
    payer = await key(process.env.TELLSLIP_PAYER ?? '.keys/devnet-deployer.json');
    keeper = await key(process.env.TELLSLIP_KEEPER ?? '.keys/keeper.json');
  });

  afterAll(async () => {
    stop = true;
    await loop;
  });

  it('knows it is on localnet', async () => {
    expect(await clusterOf(chain)).toBe('localnet');
  });

  it('runs the whole guard: arm, dump, trip, observe, sell to the owner', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tellslip-coins-'));
    run = await e2e(chain, payer, keeper, log, { dumpAfterMs: 1_000, coinsDir: dir });
    expect(run.proceeds).toBeGreaterThan(0n);
    expect(readdirSync(dir)).toEqual([`localnet-${run.coin.mint}.json`]);
    const events = logs.map((l) => l.event);
    for (const e of ['coin', 'armed', 'insider_sold', 'trip', 'observe', 'sell', 'sold', 'done']) expect(events, JSON.stringify(events)).toContain(e);
    const hooks = logs.filter((l) => l.event === 'hook').map((l) => l.type);
    expect(hooks).toEqual(expect.arrayContaining(['tripped', 'sold']));
    // The insiders sold 90% after the first second; the early buyers held.
    expect(run.seconds).toBeGreaterThan(1);
    expect(run.seconds).toBeLessThan(240);
    const held = await chain.many(run.coin.wallets.map((w) => w.tokenAccount));
    const K = 1_000_000n;
    expect(run.coin.wallets.map((w) => w.class)).toEqual([CLASS_INSIDER, CLASS_INSIDER, 1, 1, 1, 1]);
    expect(run.coin.wallets.map((w) => tokenAccount(held.get(w.tokenAccount))?.amount)).toEqual([500_000n * K, 500_000n * K, 1_000_000n * K, 1_000_000n * K, 1_000_000n * K, 1_000_000n * K]);
    expect(run.coin.cluster).toBe('localnet');
    // Nobody can mint the coin, or arming would have refused it.
    expect(canMint((await chain.many([run.coin.mint])).get(run.coin.mint)!.data)).toBe(false);
    // The practice config: its quote mint first, small pools, a short hold.
    const c = await chain.config();
    const none = '11111111111111111111111111111111';
    expect(c).toMatchObject({
      keepers: [keeper.address, none, none],
      dexPrograms: [CPMM_DEVNET, PUMPSWAP],
      quoteMints: [run.coin.quoteMint, WSOL],
      minPoolQuote: [50n * SOL, 50n * SOL],
      maxGuardQuote: [2n * SOL, 2n * SOL],
      globalCapQuote: [1_000n * SOL, 100n * SOL],
      ownerReserveBps: 100,
      holdSlots: 10,
      keeperWindowSlots: 75,
    });
  }, 240_000);

  it('keeps the existing config', async () => {
    const before = await chain.config();
    expect(await ensureConfig(chain, payer, keeper.address, log)).toBe(before.quoteMints[0]);
  });

  it('lends a practice coin, topping the pool and wallets back up first', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tellslip-practice-'));
    saveCoin(dir, run.coin);
    practice = new Practice(chain, payer, loadCoins(dir, 'localnet'), 'localnet');
    const { signer: owner } = await (await import('../src/practice')).newWallet();
    const lease = await practice.lease(owner.address);
    expect(lease).toMatchObject({ cluster: 'localnet', mint: run.coin.mint, pool: run.coin.pool, amount: LEASE_AMOUNT.toString() });
    expect(lease.watched).toHaveLength(run.coin.wallets.length);

    const got = await chain.many([lease.ownerTokenAccount, run.coin.quoteVault, ...run.coin.wallets.map((w) => w.tokenAccount)]);
    expect(tokenAccount(got.get(lease.ownerTokenAccount))?.amount).toBe(LEASE_AMOUNT);
    expect(tokenAccount(got.get(run.coin.quoteVault))!.amount).toBeGreaterThanOrEqual(100_000_000_000n);
    for (const w of run.coin.wallets) {
      expect(tokenAccount(got.get(w.tokenAccount))!.amount).toBe(w.class === CLASS_INSIDER ? 5_000_000_000_000n : 1_000_000_000_000n);
    }
    const sol = await chain.rpc.getBalance(owner.address, { commitment: 'confirmed' }).send();
    expect(sol.value).toBe(20_000_000n);

    // A second lease for the same owner sends no more SOL.
    await practice.lease(owner.address);
    expect((await chain.rpc.getBalance(owner.address, { commitment: 'confirmed' }).send()).value).toBe(20_000_000n);
  }, 120_000);

  it('dumps in two stages and refuses coins it does not hold', async () => {
    const start = await practice.dump(run.coin.mint);
    expect(start).toHaveLength(run.coin.wallets.filter((w) => w.class === CLASS_INSIDER).length);
    const rest = await practice.dump(run.coin.mint, 'rest');
    expect(rest).toHaveLength(run.coin.wallets.length);
    const empty = await practice.dump(run.coin.mint, 'rest');
    expect(empty.length).toBeLessThan(run.coin.wallets.length);
    await expect(practice.dump(payer.address)).rejects.toThrow('Not a practice coin');
  }, 120_000);

  it('sells the canary guard while the keeper ticks', async () => {
    const status = newStatus();
    const mem = newMemory();
    const k = { chain, payer: keeper, pumpswapFeeBps: 100n, priority: { units: 0, microLamports: 0n }, report: async () => {}, log };
    loop = runTicks({ tick: () => tick(k, mem), status, intervalMs: 500, log, stopped: () => stop });
    const r = await canary(chain, practice, 150_000);
    expect(r).toMatchObject({ ok: true, mint: run.coin.mint });
    expect(BigInt(r.proceeds!)).toBeGreaterThan(0n);
    expect(status.lastError).toBeNull();
  }, 200_000);

  it('reports a canary that never sells, and one that cannot start', async () => {
    let t0 = Date.now();
    const idle = await canary(chain, practice, 1);
    const idleSecs = (Date.now() - t0) / 1000;
    expect(idle).toMatchObject({ ok: false, error: 'No sale in time', mint: run.coin.mint });
    expect(idle.owner).toBeTypeOf('string');
    expect(idle.armSignature).toBeTypeOf('string');
    expect(idle.seconds).toBeGreaterThan(0);
    expect(idle.seconds).toBeLessThanOrEqual(idleSecs);
    const broken = await canary(chain, { lease: async () => Promise.reject(new Error('no coin')) } as unknown as Practice);
    expect(broken).toMatchObject({ ok: false, error: 'Error: no coin' });
    t0 = Date.now();
    const long = await canary(chain, { lease: async () => Promise.reject(new Error('x'.repeat(400))) } as unknown as Practice);
    expect(long.error).toBe(`Error: ${'x'.repeat(293)}`);
    expect(long.seconds).toBeGreaterThanOrEqual(0);
    expect(long.seconds).toBeLessThanOrEqual((Date.now() - t0) / 1000);
  }, 120_000);

  it('dumps a share of each insider\'s balance', async () => {
    await practice.lease(keeper.address);
    const sigs = await dumpInsiders(chain, payer, run.coin, log, 1n);
    expect(sigs).toHaveLength(run.coin.wallets.filter((w) => w.class === CLASS_INSIDER).length);
  }, 120_000);

  it('confirms an airdrop and gives up on one that never lands', async () => {
    await airdrop(chain, keeper.address, 1_000_000n);
    const never = { rpc: { requestAirdrop: () => ({ send: async () => 'sig' }), getSignatureStatuses: () => ({ send: async () => ({ value: [null] }) }) } } as unknown as Chain;
    await expect(airdrop(never, keeper.address, 1n, 2, 1)).rejects.toThrow('Airdrop not confirmed');
  });
});
