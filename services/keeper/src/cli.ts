// Practice tooling, never for mainnet.
//
//   node dist/cli.mjs e2e    --rpc http://localhost:8899   full run on localnet
//   node dist/cli.mjs config --rpc <devnet url>            create the devnet config
//   node dist/cli.mjs coin   --rpc <devnet url>            a new practice coin
//   node dist/cli.mjs dump   --rpc <url> --coin <file>     its insiders sell 90%
//
// Keys: --payer (default .keys/devnet-deployer.json, the upgrade authority)
// and --keeper (default .keys/keeper.json). Coins are saved to .keys/practice/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { type Address, type KeyPairSigner, address, createKeyPairSignerFromBytes, getProgramDerivedAddress, getAddressEncoder } from '@solana/kit';
import {
  CLASS_INSIDER,
  PUMPSWAP,
  TOKEN_PROGRAM,
  WSOL,
  armInstruction,
  findGuardPda,
  findWatchPda,
  getInitConfigInstructionAsync,
} from '@tellslip/sdk';

import { Chain, decodeWatch, tokenAccount } from './chain';
import { type PracticeCoin, CPMM_DEVNET, ataIx, confirm, createCoin, createQuoteMint, mintToIx, newWallet, swapIx, transferSol } from './practice';
import { newMemory, tick } from './tick';

const SOL = 1_000_000_000n;
const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    rpc: { type: 'string' },
    payer: { type: 'string', default: '.keys/devnet-deployer.json' },
    keeper: { type: 'string', default: '.keys/keeper.json' },
    coin: { type: 'string' },
  },
});

const load = (path: string) => createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(path, 'utf8')) as number[]));
const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));

async function clusterOf(chain: Chain): Promise<'localnet' | 'devnet'> {
  const genesis = await chain.rpc.getGenesisHash().send();
  if (genesis === 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') return 'devnet';
  if (genesis === '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d') throw new Error('This tool never runs on mainnet');
  const url = new URL(chain.url);
  if (!['localhost', '127.0.0.1', 'host.docker.internal'].includes(url.hostname)) throw new Error(`Unknown cluster at ${chain.url}`);
  return 'localnet';
}

async function airdrop(chain: Chain, to: Address, lamports: bigint) {
  const sig = await chain.rpc.requestAirdrop(to, lamports as never).send();
  for (let i = 0; i < 40; i++) {
    const { value } = await chain.rpc.getSignatureStatuses([sig]).send();
    if (value[0]?.confirmationStatus === 'confirmed' || value[0]?.confirmationStatus === 'finalized') return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Airdrop not confirmed');
}

/** The config for practice: the practice quote mint first, small pools allowed, a short hold. */
async function ensureConfig(chain: Chain, payer: KeyPairSigner, keeper: Address): Promise<Address> {
  try {
    const c = await chain.config();
    return c.quoteMints[0];
  } catch {
    // No config yet.
  }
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

function saveCoin(coin: PracticeCoin): string {
  mkdirSync('.keys/practice', { recursive: true });
  const file = join('.keys/practice', `${coin.cluster}-${coin.mint}.json`);
  writeFileSync(file, JSON.stringify(coin, null, 2));
  return file;
}

async function dump(chain: Chain, payer: KeyPairSigner, coin: PracticeCoin) {
  for (const w of coin.wallets.filter((x) => x.class === CLASS_INSIDER)) {
    const signer = await createKeyPairSignerFromBytes(Uint8Array.from(w.secret));
    const bal = tokenAccount((await chain.many([w.tokenAccount])).get(w.tokenAccount))?.amount ?? 0n;
    const sig = await confirm(chain, payer, [await swapIx(coin, signer, w.tokenAccount, w.quoteAccount, (bal * 9n) / 10n)]);
    log({ event: 'insider_sold', wallet: w.address, amount: (bal * 9n) / 10n, signature: sig });
  }
}

async function e2e(chain: Chain, payer: KeyPairSigner, keeper: KeyPairSigner) {
  await airdrop(chain, payer.address, 100n * SOL);
  await airdrop(chain, keeper.address, 10n * SOL);
  const quote = await ensureConfig(chain, payer, keeper.address);
  const coin = await createCoin(chain, 'localnet', payer, quote, 100n * SOL);
  log({ event: 'coin', mint: coin.mint, pool: coin.pool, file: saveCoin(coin) });

  // The owner buys in elsewhere: here they are simply given 100,000 tokens.
  const { signer: owner } = await newWallet();
  const amount = 100_000n * 1_000_000n;
  const ot = await ataIx(payer, owner.address, coin.mint);
  const oq = await ataIx(payer, owner.address, quote);
  await confirm(chain, payer, [transferSol(payer, owner.address, SOL / 10n), ot.ix, oq.ix, mintToIx(coin.mint, ot.address, payer, amount)]);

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
  while (Date.now() - started < 180_000) {
    await tick(k, mem);
    if (!dumped && Date.now() - started > 3_000) {
      await dump(chain, payer, coin);
      dumped = true;
    }
    const g = await chain.many([guard, ot.address, oq.address]);
    if (dumped && !g.has(guard) && mem.pending.size === 0) {
      const tokens = tokenAccount(g.get(ot.address))?.amount ?? 0n;
      const proceeds = tokenAccount(g.get(oq.address))?.amount ?? 0n;
      log({ event: 'done', seconds: (Date.now() - started) / 1000, tokensLeft: tokens, proceeds });
      if (tokens !== 0n || proceeds === 0n) throw new Error('The sale did not complete as armed');
      return;
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error('No sale within 3 minutes');
}

async function main() {
  const cmd = positionals[0];
  if (!opts.rpc) throw new Error('--rpc is required: the cluster is never implied');
  const chain = new Chain(opts.rpc);
  const cluster = await clusterOf(chain);
  const payer = await load(opts.payer!);
  if (cmd === 'e2e') {
    if (cluster !== 'localnet') throw new Error('e2e runs on localnet only');
    await e2e(chain, payer, await load(opts.keeper!));
  } else if (cmd === 'config') {
    await ensureConfig(chain, payer, (await load(opts.keeper!)).address);
  } else if (cmd === 'coin') {
    const quote = (await chain.config()).quoteMints[0];
    const coin = await createCoin(chain, cluster, payer, quote, 100n * SOL);
    log({ event: 'coin', mint: coin.mint, pool: coin.pool, file: saveCoin(coin) });
  } else if (cmd === 'dump') {
    if (!opts.coin) throw new Error('--coin <file> is required');
    await dump(chain, payer, JSON.parse(readFileSync(opts.coin, 'utf8')) as PracticeCoin);
  } else {
    throw new Error(`Unknown command ${cmd ?? ''}; see the header of src/cli.ts`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
