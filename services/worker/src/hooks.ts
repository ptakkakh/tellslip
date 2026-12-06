// Inbound events: the keeper's guard events and Helius's "token arrived in a
// wallet" webhook. Both end as pushes to the wallet's own devices.
import { tokensOf } from './devices';
import type { Env } from './env';
import { push } from './fcm';
import { hmac, HttpError, json, same } from './http';

export type KeeperEvent = {
  type: 'tripped' | 'sold' | 'failed';
  owner: string;
  mint: string;
  symbol?: string;
  amount?: string;
  proceeds?: string;
  quote?: string;
  signature?: string;
  at: string;
};

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function keeper(env: Env, req: Request): Promise<Response> {
  if (!env.KEEPER_HOOK_SECRET) throw new HttpError(503, 'Keeper hook not configured');
  const raw = await req.text();
  const sig = req.headers.get('x-tellslip-signature') ?? '';
  if (!same(sig, hex(await hmac(env.KEEPER_HOOK_SECRET, raw)))) throw new HttpError(401, 'Bad signature');
  const e = JSON.parse(raw) as KeeperEvent;
  const name = e.symbol ?? `${e.mint.slice(0, 4)}…`;
  const text = {
    tripped: { title: `Selling ${name} in a few seconds`, body: 'The wallets you watch started selling.' },
    sold: { title: `You are out of ${name}`, body: `Sold ${e.amount ?? ''} for ${e.proceeds ?? ''} ${e.quote ?? ''}. Your rule, carried out by a Solana program.` },
    failed: { title: `${name}: the sale did not go through`, body: 'The price fell below your floor. Your tokens are where they were.' },
  }[e.type];
  if (!text) throw new HttpError(400, 'Unknown event');
  const data: Record<string, string> = Object.fromEntries(Object.entries(e).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  const sent = await push(env, await tokensOf(env, e.owner), { ...text, data });
  return json({ sent });
}

type HeliusTx = { signature?: string; tokenTransfers?: { toUserAccount?: string; mint?: string }[] };

/** Mints never offered for a guard: quote tokens. */
const QUOTES = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqgM9KCK4C3Y8f3LGKdbuKnYjGcwFRX',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

export async function helius(env: Env, req: Request): Promise<Response> {
  if (!env.HELIUS_WEBHOOK_SECRET) throw new HttpError(503, 'Helius hook not configured');
  if (!same(req.headers.get('authorization') ?? '', env.HELIUS_WEBHOOK_SECRET)) throw new HttpError(401, 'Bad secret');
  const txs = (await req.json()) as HeliusTx[];
  let sent = 0;
  for (const tx of Array.isArray(txs) ? txs : []) {
    for (const t of tx.tokenTransfers ?? []) {
      if (!t.toUserAccount || !t.mint || QUOTES.has(t.mint)) continue;
      const seen = `seen:${t.toUserAccount}:${t.mint}`;
      if (await env.STATE.get(seen)) continue;
      const tokens = await tokensOf(env, t.toUserAccount);
      if (tokens.length === 0) continue;
      await env.STATE.put(seen, '1', { expirationTtl: 3600 });
      sent += await push(env, tokens, {
        title: 'Guard this token?',
        body: 'A new token arrived in your wallet. Open Tellslip to see who would be watched.',
        data: { type: 'new_token', mint: t.mint, signature: tx.signature ?? '' },
      });
    }
  }
  return json({ sent });
}
