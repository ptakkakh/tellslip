// JSON-RPC relay. The app reads accounts and sends signed transactions
// through here so RPC keys stay out of the APK. Only these methods pass, and
// the cluster is always explicit in the path.
import type { Env } from './env';
import { HttpError, json, readJson } from './http';

const METHODS = new Set([
  'getAccountInfo',
  'getBalance',
  'getBlockHeight',
  'getBlockTime',
  'getFeeForMessage',
  'getLatestBlockhash',
  'getMinimumBalanceForRentExemption',
  'getMultipleAccounts',
  'getProgramAccounts',
  'getSignatureStatuses',
  'getSignaturesForAddress',
  'getSlot',
  'getTokenAccountBalance',
  'getTokenAccountsByOwner',
  'getTransaction',
  'isBlockhashValid',
  'sendTransaction',
  'simulateTransaction',
]);

type Call = { jsonrpc: '2.0'; id: unknown; method: string; params?: unknown };

export function upstream(env: Env, cluster: string): string {
  if (cluster === 'mainnet') return env.RPC_MAINNET;
  if (cluster === 'devnet') return env.RPC_DEVNET;
  throw new HttpError(404, 'Unknown cluster');
}

export async function relay(env: Env, cluster: string, req: Request): Promise<Response> {
  const url = upstream(env, cluster);
  const body = await readJson<Call | Call[]>(req, 256 * 1024);
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length === 0 || calls.length > 20) throw new HttpError(400, 'Between 1 and 20 calls');
  for (const c of calls) {
    if (!c || c.jsonrpc !== '2.0' || typeof c.method !== 'string' || !METHODS.has(c.method)) {
      throw new HttpError(403, `Method not allowed: ${c?.method}`);
    }
  }
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

