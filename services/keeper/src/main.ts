// Keeper entry point: reads the settings, starts the HTTP server, the canary
// and the tick loop. The logic lives in config.ts, server.ts and loop.ts.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

import { address, createKeyPairSignerFromBytes } from '@solana/kit';
import { PUMPSWAP, getInitWatchInstructionAsync } from '@tellslip/sdk';

import { canary } from './canary';
import { Chain } from './chain';
import { readConfig } from './config';
import { report } from './hook';
import { Practice, loadCoins, parseCoins } from './lease';
import { runTicks } from './loop';
import { Market, parseMarket } from './market';
import { confirm } from './practice';
import { History } from './shadow/history';
import { cachedCandidates, programPools, sheet } from './sheet';
import { bigints, handler, newStatus, serializer } from './server';
import { newMemory, tick } from './tick';

async function main() {
  const c = readConfig(process.env, (path) => readFileSync(path, 'utf8'));
  const payer = await createKeyPairSignerFromBytes(c.keeperSecret);
  const chain = new Chain(c.rpcUrl, c.programId);
  const log = (line: Record<string, unknown>) => console.log(JSON.stringify({ at: new Date().toISOString(), cluster: c.cluster, ...line }, bigints));
  const status = newStatus();
  const serial = serializer();

  let practice: Practice | undefined;
  let market: Market | undefined;
  const routes: Record<string, (b: Record<string, string>) => Promise<object>> = {};
  if (c.practice) {
    const funder = await createKeyPairSignerFromBytes(c.practice.payerSecret);
    const cluster = c.cluster as 'devnet' | 'localnet';
    const coins = 'json' in c.practice.coins ? parseCoins(c.practice.coins.json, cluster) : loadCoins(c.practice.coins.dir, cluster);
    practice = new Practice(chain, funder, coins, cluster);

    // The guard sheet for any token; the funder pays for a pool's first watch.
    const history = new History(chain);
    const deps = {
      chain,
      cluster: c.cluster,
      config: () => chain.config(),
      pools: programPools(chain, PUMPSWAP),
      candidates: cachedCandidates((i: Parameters<History['candidates']>[0]) => history.candidates(i)),
      initWatch: async (pool: Parameters<typeof getInitWatchInstructionAsync>[0]['poolState']) => {
        await serial(async () => confirm(chain, funder, [await getInitWatchInstructionAsync({ payer: funder, poolState: pool }, { programAddress: chain.program })]));
      },
    };
    routes['/sheet'] = (b) => sheet(deps, address(b.mint), address(b.owner));

    if (c.market) {
      const m = new Market(chain, funder, parseMarket(c.market.coins, cluster), { minDelayS: c.market.minDelayS, maxDelayS: c.market.maxDelayS, log });
      market = m;
      routes['/market/coins'] = async () => ({ coins: await m.list() });
      routes['/market/faucet'] = (b) => serial(() => m.faucet(address(b.owner)));
    }
  }

  createServer(
    handler({
      cluster: c.cluster,
      keeper: payer.address,
      status,
      intervalMs: c.intervalMs,
      practice: practice && c.practice ? { desk: practice, secret: c.practice.secret, serial, routes } : undefined,
      log,
    }),
  ).listen(c.port);

  if (practice && c.practice && c.practice.canaryEveryMs > 0) {
    const p = practice;
    const run = () =>
      serial(() => canary(chain, p)).then((r) => {
        status.canary = r;
        log({ event: 'canary', ...r });
      });
    setTimeout(run, 10_000);
    setInterval(run, c.practice.canaryEveryMs);
  }

  if (market) {
    // The market's insiders sell on their own: a pass every 10 seconds.
    const m = market;
    setInterval(() => {
      serial(async () => m.step(await chain.guards(), Date.now() / 1000)).catch((e: unknown) => log({ event: 'market', error: String(e).slice(0, 300) }));
    }, 10_000);
  }

  const k = {
    chain,
    payer,
    pumpswapFeeBps: c.pumpswapFeeBps,
    priority: { units: 0, microLamports: c.microLamports, tip: c.tip },
    report: (e: Parameters<typeof report>[2]) => report(c.hook.url, c.hook.secret, e),
    log,
  };
  log({ event: 'start', keeper: payer.address, program: chain.program, intervalMs: c.intervalMs });
  let stop = false;
  process.on('SIGTERM', () => (stop = true));
  process.on('SIGINT', () => (stop = true));
  const mem = newMemory();
  await runTicks({ tick: () => tick(k, mem), status, intervalMs: c.intervalMs, log, stopped: () => stop });
  log({ event: 'stop' });
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
