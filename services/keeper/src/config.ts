// The keeper's settings, read from the environment once at start. Secrets are
// either inline (KEEPER_KEYPAIR, PRACTICE_PAYER, PRACTICE_COINS, MARKET_COINS) or
// a file path (*_PATH, PRACTICE_COINS_DIR).
import { type Address, address } from '@solana/kit';

export type Cluster = 'devnet' | 'mainnet' | 'localnet';

export type KeeperConfig = {
  cluster: Cluster;
  rpcUrl: string;
  keeperSecret: Uint8Array;
  programId?: Address;
  intervalMs: number;
  port: number;
  hook: { url?: string; secret?: string };
  pumpswapFeeBps: bigint;
  microLamports: bigint;
  tip?: { to: Address; lamports: bigint };
  practice?: { coins: { dir: string } | { json: string }; secret: string; payerSecret: Uint8Array; canaryEveryMs: number };
  /** The devnet market (market.ts): its coins and the seconds from arming to a dump. Needs practice. */
  market?: { coins: string; minDelayS: number; maxDelayS: number };
};

type Env = Record<string, string | undefined>;

const keypair = (json: string, name: string) => {
  const bytes = JSON.parse(json) as unknown;
  if (!Array.isArray(bytes) || bytes.length !== 64) throw new Error(`${name} is not a 64-byte keypair`);
  return Uint8Array.from(bytes as number[]);
};

const number = (env: Env, name: string, fallback: number) => {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} is not a number`);
  return n;
};

export function readConfig(env: Env, readFile: (path: string) => string): KeeperConfig {
  const need = (name: string) => {
    const v = env[name];
    if (!v) throw new Error(`${name} is not set`);
    return v;
  };
  const secret = (inline: string, path: string) => keypair(env[inline] ?? readFile(need(path)), inline);

  const cluster = need('CLUSTER');
  if (cluster !== 'devnet' && cluster !== 'mainnet' && cluster !== 'localnet') throw new Error(`Unknown CLUSTER ${cluster}`);

  let practice: KeeperConfig['practice'];
  if ((env.PRACTICE_COINS || env.PRACTICE_COINS_DIR) && env.PRACTICE_SECRET) {
    if (cluster === 'mainnet') throw new Error('Practice never runs on mainnet');
    practice = {
      coins: env.PRACTICE_COINS ? { json: env.PRACTICE_COINS } : { dir: env.PRACTICE_COINS_DIR! },
      secret: env.PRACTICE_SECRET,
      payerSecret: secret('PRACTICE_PAYER', 'PRACTICE_PAYER_PATH'),
      canaryEveryMs: number(env, 'CANARY_EVERY_MS', 0),
    };
  }

  let market: KeeperConfig['market'];
  if (practice && (env.MARKET_COINS || env.MARKET_COINS_PATH)) {
    const minDelayS = number(env, 'MARKET_DELAY_MIN_S', 120);
    const maxDelayS = number(env, 'MARKET_DELAY_MAX_S', 900);
    if (maxDelayS < minDelayS) throw new Error('MARKET_DELAY_MAX_S is below MARKET_DELAY_MIN_S');
    market = { coins: env.MARKET_COINS ?? readFile(env.MARKET_COINS_PATH!), minDelayS, maxDelayS };
  }

  return {
    cluster,
    rpcUrl: need('RPC_URL'),
    keeperSecret: secret('KEEPER_KEYPAIR', 'KEEPER_KEYPAIR_PATH'),
    programId: env.PROGRAM_ID ? address(env.PROGRAM_ID) : undefined,
    intervalMs: number(env, 'TICK_MS', 2000),
    port: number(env, 'PORT', 8080),
    hook: { url: env.WORKER_HOOK_URL, secret: env.KEEPER_HOOK_SECRET },
    pumpswapFeeBps: BigInt(number(env, 'PUMPSWAP_FEE_BPS', 100)),
    microLamports: BigInt(number(env, 'PRIORITY_MICROLAMPORTS', 50_000)),
    tip: env.JITO_TIP_ACCOUNT ? { to: address(env.JITO_TIP_ACCOUNT), lamports: BigInt(number(env, 'JITO_TIP_LAMPORTS', 0)) } : undefined,
    practice,
    market,
  };
}
