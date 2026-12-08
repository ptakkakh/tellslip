// The guard sheet and the devnet market, both served by the devnet keeper:
// this forwards with the shared secret and limits each install. The sheet
// reads chain history and the keeper keeps it for ten minutes, so nothing is
// cached here, which keeps KV writes for the faucet's daily count.
import type { Env } from './env';
import { HttpError, readJson } from './http';
import { BASE58, daily, forward } from './practice';

/** Faucet gifts one install may take per day. */
export const FAUCETS_PER_DAY = 5;

const addr = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !BASE58.test(v)) throw new HttpError(400, `Bad ${what}`);
  return v;
};

/** Who would be watched for `owner` arming `mint`, or why it cannot be guarded. */
export async function sheet(env: Env, req: Request): Promise<Response> {
  const b = await readJson<{ mint?: string; owner?: string }>(req);
  return forward(env, '/sheet', { mint: addr(b.mint, 'mint'), owner: addr(b.owner, 'owner') });
}

export function coins(env: Env): Promise<Response> {
  return forward(env, '/market/coins', {});
}

/** Practice quote and fee SOL for `owner`, a few times a day per install. */
export async function faucet(env: Env, install: string, req: Request): Promise<Response> {
  const owner = addr((await readJson<{ owner?: string }>(req)).owner, 'owner');
  const giveBack = await daily(env, install, 'faucet', FAUCETS_PER_DAY);
  return forward(env, '/market/faucet', { owner }).catch(async (e: unknown) => {
    await giveBack();
    throw e;
  });
}
