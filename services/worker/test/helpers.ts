import { vi } from 'vitest';

import type { Env, KV } from '../src/env';
import worker from '../src/index';

export class MemoryKV implements KV {
  map = new Map<string, { value: string; ttl?: number }>();
  async get(key: string) {
    return this.map.get(key)?.value ?? null;
  }
  async put(key: string, value: string, options?: { expirationTtl?: number }) {
    this.map.set(key, { value, ttl: options?.expirationTtl });
  }
  async delete(key: string) {
    this.map.delete(key);
  }
}

export function makeEnv(overrides: Partial<Env> = {}): Env & { CACHE: MemoryKV; STATE: MemoryKV } {
  return {
    CACHE: new MemoryKV(),
    STATE: new MemoryKV(),
    CG_BASE: 'https://pro-api.coingecko.com/api/v3',
    COINGECKO_API_KEY: 'test-key',
    SESSION_SECRET: 'test-session-secret',
    SIWS_DOMAIN: 'tellslip.app',
    RPC_MAINNET: 'https://rpc.mainnet.test',
    RPC_DEVNET: 'https://rpc.devnet.test',
    ...overrides,
  } as Env & { CACHE: MemoryKV; STATE: MemoryKV };
}

export const INSTALL = '3f1c2b6a-8d4e-4c1a-9b2f-0a1b2c3d4e5f';

export function call(env: Env, path: string, init: RequestInit & { install?: string | null } = {}) {
  const headers = new Headers(init.headers);
  if (init.install !== null) headers.set('x-install-id', init.install ?? INSTALL);
  return worker.fetch(new Request(`https://worker.test${path}`, { ...init, headers }), env);
}

export type Mock = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** Replaces global fetch; returns the list of calls made. */
export function mockFetch(handler: Mock) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  });
  return calls;
}

export const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
