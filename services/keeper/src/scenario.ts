// Practice tooling behind cli.ts: which cluster an RPC serves, the practice
// config, insider dumps and the full end-to-end run on localnet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Address, type KeyPairSigner, address, createKeyPairSignerFromBytes, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit';
import {
  CLASS_INSIDER,
  PUMPSWAP,
  TOKEN_PROGRAM,
  WSOL,
  ata,
  armInstruction,
  findGuardPda,
  findWatchPda,
  getInitConfigInstructionAsync,
} from '@tellslip/sdk';

import { type Chain, decodeWatch, tokenAccount } from './chain';
import { type PracticeCoin, CPMM_DEVNET, ataIx, confirm, createCoin, createQuoteMint, newWallet, swapIx, transferIx, transferSol } from './practice';
import { newMemory, tick } from './tick';

export const SOL = 1_000_000_000n;
export const GENESIS = {
  devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
} as const;

export type Log = (line: Record<string, unknown>) => void;

/** devnet or localnet; mainnet and unknown hosts are refused. */
export async function clusterOf(chain: Chain): Promise<'localnet' | 'devnet'> {
  const genesis = await chain.rpc.getGenesisHash().send();
  if (genesis === GENESIS.devnet) return 'devnet';
  if (genesis === GENESIS.mainnet) throw new Error('This tool never runs on mainnet');
  const host = new URL(chain.url).hostname;
  if (!['localhost', '127.0.0.1', 'host.docker.internal'].includes(host)) throw new Error(`Unknown cluster at ${chain.url}`);
  return 'localnet';
}

export async function airdrop(chain: Chain, to: Address, lamports: bigint, tries = 40, waitMs = 500) {
  const sig = await chain.rpc.requestAirdrop(to, lamports as never).send();
  for (let i = 0; i < tries; i++) {
    const { value } = await chain.rpc.getSignatureStatuses([sig]).send();
    const s = value[0]?.confirmationStatus;
    if (s === 'confirmed' || s === 'finalized') return;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  throw new Error('Airdrop not confirmed');
}

/** The config for practice: the practice quote mint first, small pools allowed, a short hold. */
export async function ensureConfig(chain: Chain, payer: KeyPairSigner, keeper: Address, log: Log): Promise<Address> {
  const existing = await chain.config().catch(() => null);
  if (existing) return existing.quoteMints[0];
  const quote = await createQuoteMint(chain, payer);
  const loader = address('BPFLoaderUpgradeab1e11111111111111111111111');
  const [programData] = await getProgramDerivedAddress({ programAddress: loader, seeds: [getAddressEncoder().encode(chain.program)] });
  const none = address('11111111111111111111111111111111');
  const ix = await getInitConfigInstructionAsync(
    {
      admin: payer,
      programData,
      keepers: [keeper, none, none],
      dexPrograms: [CPMM_DEVNET, PUMPSWAP],
      quoteMints: [quote, WSOL],
      limits: {
        minPoolQuote: [50n * SOL, 50n * SOL],
        maxGuardQuote: [2n * SOL, 2n * SOL],
        globalCapQuote: [1_000n * SOL, 100n * SOL],
        ownerReserveBps: 100,
        holdSlots: 10,
        keeperWindowSlots: 75,
      },
    },
    { programAddress: chain.program },
  );
  await confirm(chain, payer, [ix]);
  log({ event: 'config', quoteMint: quote, keeper });
  return quote;
}

export function saveCoin(dir: string, coin: PracticeCoin): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${coin.cluster}-${coin.mint}.json`);
  writeFileSync(file, JSON.stringify(coin, null, 2));
  return file;
}

/** Each insider sells `share` tenths of what it holds. */
export async function dumpInsiders(chain: Chain, payer: KeyPairSigner, coin: PracticeCoin, log: Log, share = 9n): Promise<string[]> {
  const sigs: string[] = [];
  for (const w of coin.wallets.filter((x) => x.class === CLASS_INSIDER)) {
    const signer = await createKeyPairSignerFromBytes(Uint8Array.from(w.secret));
    const bal = tokenAccount((await chain.many([w.tokenAccount])).get(w.tokenAccount))?.amount ?? 0n;
    const amount = (bal * share) / 10n;
    const sig = await confirm(chain, payer, [await swapIx(coin, signer, w.tokenAccount, w.quoteAccount, amount)]);
    log({ event: 'insider_sold', wallet: w.address, amount, signature: sig });
    sigs.push(sig);
  }
  return sigs;
}

export type E2eResult = { seconds: number; proceeds: bigint; coin: PracticeCoin; owner: Address };

/** Arm a guard on a new coin, dump its insiders, and tick until the keeper sold. */
export async function e2e(
  chain: Chain,
  payer: KeyPairSigner,
  keeper: KeyPairSigner,
  log: Log,
  opts: { timeoutMs?: number; dumpAfterMs?: number; coinsDir?: string } = {},
): Promise<E2eResult> {
  const timeoutMs = opts.timeoutMs ?? 180_000;
  await airdrop(chain, payer.address, 100n * SOL);
  await airdrop(chain, keeper.address, 10n * SOL);
  const quote = await ensureConfig(chain, payer, keeper.address, log);
  const coin = await createCoin(chain, 'localnet', payer, quote, 100n * SOL);
  log({ event: 'coin', mint: coin.mint, pool: coin.pool, file: opts.coinsDir ? saveCoin(opts.coinsDir, coin) : null });

  // The owner buys in elsewhere: here they are simply given 100,000 tokens.
  const { signer: owner } = await newWallet();
  const amount = 100_000n * 1_000_000n;
  const ot = await ataIx(payer, owner.address, coin.mint);
  const oq = await ataIx(payer, owner.address, quote);
  const stock = await ata(payer.address, coin.mint);
  await confirm(chain, payer, [transferSol(payer, owner.address, SOL / 10n), ot.ix, oq.ix, transferIx(stock, ot.address, payer, amount)]);

  const [watchAddress] = await findWatchPda({ poolState: coin.pool }, { programAddress: chain.program });
  const watch = decodeWatch((await chain.many([watchAddress])).get(watchAddress)!.data);
  const arm = await armInstruction({
    owner,
    watchAddress,
    watch,
    lpMint: coin.lpMint,
    ownerTokenAccount: ot.address,
    amount,
    watched: coin.wallets.map((w) => ({ account: w.tokenAccount, class: w.class })),
    tokenProgram: TOKEN_PROGRAM,
    quoteTokenProgram: TOKEN_PROGRAM,
  });
  log({ event: 'armed', owner: owner.address, signature: await confirm(chain, owner, [arm]) });
  const [guard] = await findGuardPda({ owner: owner.address, mint: coin.mint }, { programAddress: chain.program });

  const k = {
    chain,
    payer: keeper,
    pumpswapFeeBps: 100n,
    priority: { units: 0, microLamports: 0n },
    report: async (e: object) => log({ event: 'hook', ...e }),
    log: (l: Record<string, unknown>) => log({ keeper: true, ...l }),
  };
  const mem = newMemory();
  const started = Date.now();
  let dumped = false;
  while (Date.now() - started < timeoutMs) {
    await tick(k, mem);
    if (!dumped && Date.now() - started > (opts.dumpAfterMs ?? 3_000)) {
      await dumpInsiders(chain, payer, coin, log);
      dumped = true;
    }
    const g = await chain.many([guard, ot.address, oq.address]);
    if (dumped && !g.has(guard) && mem.pending.size === 0) {
      const tokens = tokenAccount(g.get(ot.address))?.amount ?? 0n;
      const proceeds = tokenAccount(g.get(oq.address))?.amount ?? 0n;
      const seconds = (Date.now() - started) / 1000;
      log({ event: 'done', seconds, tokensLeft: tokens, proceeds });
      if (tokens !== 0n || proceeds === 0n) throw new Error('The sale did not complete as armed');
      return { seconds, proceeds, coin, owner: owner.address };
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`No sale within ${timeoutMs / 1000} s`);
}
