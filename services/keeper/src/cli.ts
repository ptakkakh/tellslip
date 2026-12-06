// Practice tooling, never for mainnet. The work is in scenario.ts.
//
//   node dist/cli.mjs e2e    --rpc http://localhost:8899   full run on localnet
//   node dist/cli.mjs config --rpc <devnet url>            create the devnet config
//   node dist/cli.mjs coin   --rpc <devnet url>            a new practice coin
//   node dist/cli.mjs dump   --rpc <url> --coin <file>     its insiders sell 90%
//
// Keys: --payer (default .keys/devnet-deployer.json, the upgrade authority)
// and --keeper (default .keys/keeper.json). Coins are saved to .keys/practice/.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { createKeyPairSignerFromBytes } from '@solana/kit';

import { Chain } from './chain';
import { type PracticeCoin, createCoin } from './practice';
import { SOL, clusterOf, dumpInsiders, e2e, ensureConfig, saveCoin } from './scenario';

const COINS = '.keys/practice';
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

async function main() {
  const cmd = positionals[0];
  if (!opts.rpc) throw new Error('--rpc is required: the cluster is never implied');
  const chain = new Chain(opts.rpc);
  const cluster = await clusterOf(chain);
  const payer = await load(opts.payer!);
  if (cmd === 'e2e') {
    if (cluster !== 'localnet') throw new Error('e2e runs on localnet only');
    await e2e(chain, payer, await load(opts.keeper!), log, { coinsDir: COINS });
  } else if (cmd === 'config') {
    await ensureConfig(chain, payer, (await load(opts.keeper!)).address, log);
  } else if (cmd === 'coin') {
    const quote = (await chain.config()).quoteMints[0];
    const coin = await createCoin(chain, cluster, payer, quote, 100n * SOL);
    log({ event: 'coin', mint: coin.mint, pool: coin.pool, file: saveCoin(COINS, coin) });
  } else if (cmd === 'dump') {
    if (!opts.coin) throw new Error('--coin <file> is required');
    await dumpInsiders(chain, payer, JSON.parse(readFileSync(opts.coin, 'utf8')) as PracticeCoin, log);
  } else {
    throw new Error(`Unknown command ${cmd ?? ''}; see the header of src/cli.ts`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
