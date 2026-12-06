// Keeper entry point: a loop of ticks and a small HTTP server for health
// checks (`/health`) and the latest tick (`/status`).
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

import { address, createKeyPairSignerFromBytes } from '@solana/kit';

import { Chain } from './chain';
import { report } from './hook';
import { type TickResult, newMemory, tick } from './tick';

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

async function main() {
  const cluster = need('CLUSTER');
  if (!['devnet', 'mainnet', 'localnet'].includes(cluster)) throw new Error(`Unknown CLUSTER ${cluster}`);
  const rpcUrl = need('RPC_URL');
  const secret = process.env.KEEPER_KEYPAIR ?? readFileSync(need('KEEPER_KEYPAIR_PATH'), 'utf8');
  const payer = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(secret) as number[]));
  const chain = new Chain(rpcUrl, process.env.PROGRAM_ID ? address(process.env.PROGRAM_ID) : undefined);
  const intervalMs = Number(process.env.TICK_MS ?? 2000);
  const hookUrl = process.env.WORKER_HOOK_URL;
  const hookSecret = process.env.KEEPER_HOOK_SECRET;
  const log = (line: Record<string, unknown>) => console.log(JSON.stringify({ at: new Date().toISOString(), cluster, ...line }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));

  const k = {
    chain,
    payer,
    pumpswapFeeBps: BigInt(process.env.PUMPSWAP_FEE_BPS ?? 100),
    priority: {
      units: 0,
      microLamports: BigInt(process.env.PRIORITY_MICROLAMPORTS ?? 50_000),
      tip: process.env.JITO_TIP_ACCOUNT ? { to: address(process.env.JITO_TIP_ACCOUNT), lamports: BigInt(process.env.JITO_TIP_LAMPORTS ?? 0) } : undefined,
    },
    report: (e: Parameters<typeof report>[2]) => report(hookUrl, hookSecret, e),
    log,
  };

  let last: (TickResult & { at: string }) | null = null;
  let lastError: string | null = null;
  const port = Number(process.env.PORT ?? 8080);
  createServer((req, res) => {
    const fresh = last !== null && Date.now() - Date.parse(last.at) < Math.max(30_000, intervalMs * 10);
    if (req.url === '/health') {
      res.writeHead(fresh ? 200 : 503).end(fresh ? 'ok' : 'stale');
    } else if (req.url === '/status') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ cluster, keeper: payer.address, last, lastError }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    } else {
      res.writeHead(404).end();
    }
  }).listen(port);

  log({ event: 'start', keeper: payer.address, program: chain.program, intervalMs });
  const mem = newMemory();
  let stop = false;
  process.on('SIGTERM', () => (stop = true));
  process.on('SIGINT', () => (stop = true));
  while (!stop) {
    const started = Date.now();
    let wait = intervalMs;
    try {
      const r = await tick(k, mem);
      last = { ...r, at: new Date().toISOString() };
      lastError = null;
      if (r.sent || r.errors) log({ event: 'tick', ...r });
    } catch (e) {
      lastError = String(e).slice(0, 500);
      log({ event: 'tick_failed', error: lastError });
      wait = Math.max(intervalMs, 10_000);
    }
    await new Promise((r) => setTimeout(r, Math.max(0, wait - (Date.now() - started))));
  }
  log({ event: 'stop' });
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
