// Tellslip Worker: the only server the app talks to.
import { governor, proxy } from './coingecko';
import { register, unregister } from './devices';
import type { Env } from './env';
import { helius, keeper } from './hooks';
import { HttpError, installId, json, readJson } from './http';
import { limit } from './limits';
import { coins, faucet, sheet } from './market';
import { dump, lease } from './practice';
import { relay } from './rpc';
import { nonce, session, verify } from './siws';

export type { Env } from './env';

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname;
  const m = req.method;

  if (p === '/health') return json({ ok: true, time: new Date().toISOString() });

  // Server-to-server hooks carry their own secrets.
  if (m === 'POST' && p === '/v1/hooks/keeper') return keeper(env, req);
  if (m === 'POST' && p === '/v1/hooks/helius') return helius(env, req);

  const install = installId(req);
  if (m === 'GET' && p.startsWith('/v1/cg/')) {
    await limit(env, install, 'cg', 60);
    return proxy(env, p.slice('/v1/cg/'.length), url.searchParams);
  }
  if (m === 'POST' && p.startsWith('/v1/rpc/')) {
    await limit(env, install, 'rpc', 120);
    return relay(env, p.slice('/v1/rpc/'.length), req);
  }
  if (m === 'GET' && p === '/v1/auth/nonce') {
    await limit(env, install, 'auth', 10);
    return json(await nonce(env));
  }
  if (m === 'POST' && p === '/v1/auth/verify') {
    await limit(env, install, 'auth', 10);
    return json(await verify(env, await readJson(req)));
  }
  if (m === 'POST' && p === '/v1/practice/lease') {
    await limit(env, install, 'practice', 5);
    return lease(env, install, req);
  }
  if (m === 'POST' && p === '/v1/practice/dump') {
    await limit(env, install, 'practice', 5);
    return dump(env, install, req);
  }
  if (m === 'POST' && p === '/v1/sheet') {
    await limit(env, install, 'sheet', 20);
    return sheet(env, req);
  }
  if (m === 'GET' && p === '/v1/market/coins') {
    await limit(env, install, 'sheet', 20);
    return coins(env);
  }
  if (m === 'POST' && p === '/v1/market/faucet') {
    await limit(env, install, 'practice', 5);
    return faucet(env, install, req);
  }
  if (p === '/v1/devices') {
    const wallet = await session(env, req);
    if (m === 'POST') {
      const { fcmToken } = await readJson<{ fcmToken?: string | null }>(req);
      if (fcmToken != null && (typeof fcmToken !== 'string' || fcmToken.length > 4096)) throw new HttpError(400, 'Bad token');
      return json(await register(env, wallet, install, fcmToken ?? null));
    }
    if (m === 'DELETE') {
      await unregister(env, install);
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await route(req, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on our side' }, 500);
    }
  },
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await governor(env);
  },
};
