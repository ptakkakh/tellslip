// The keeper's HTTP surface: `/health` (200 while ticks are fresh), `/status`
// (the last tick, error and canary) and, on devnet and localnet, the practice
// endpoints the Worker calls with the shared secret, the guard sheet and the
// devnet market.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { type Address, address } from '@solana/kit';

import type { CanaryResult } from './canary';
import type { TickResult } from './tick';

export type Status = {
  last: (TickResult & { at: string }) | null;
  lastError: string | null;
  canary: CanaryResult | null;
};

export const newStatus = (): Status => ({ last: null, lastError: null, canary: null });

/** What the practice endpoints need from `Practice`. */
export type PracticeDesk = {
  lease(owner: Address): Promise<object>;
  dump(mint: string, stage: 'start' | 'rest'): Promise<string[]>;
};

/** Runs jobs one after another; a failed job does not stop the next. */
export function serializer() {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(f: () => Promise<T>): Promise<T> => {
    const run = queue.then(f, f);
    queue = run.catch(() => {});
    return run;
  };
}

export const MAX_BODY = 4096;

export function sameSecret(got: string | string[] | undefined, secret: string | undefined): boolean {
  if (typeof got !== 'string' || !secret || got.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

export function readBody(req: IncomingMessage): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > MAX_BODY) {
        req.destroy();
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}') as Record<string, string>);
      } catch (e) {
        reject(e);
      }
    });
  });
}

export const bigints = (_: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v);

export type ServerOptions = {
  cluster: string;
  keeper: Address;
  status: Status;
  intervalMs: number;
  practice?: {
    desk: PracticeDesk;
    secret: string;
    serial: ReturnType<typeof serializer>;
    /** More POST endpoints behind the same secret: the guard sheet and the devnet market. */
    routes?: Record<string, (body: Record<string, string>) => Promise<object>>;
  };
  log: (line: Record<string, unknown>) => void;
  now?: () => number;
};

export function handler(o: ServerOptions) {
  const now = o.now ?? Date.now;
  return (req: IncomingMessage, res: ServerResponse) => {
    const path = req.url;
    const route = o.practice && path ? o.practice.routes?.[path] : undefined;
    if (o.practice && req.method === 'POST' && (path === '/practice/lease' || path === '/practice/dump' || route)) {
      const { desk, secret, serial } = o.practice;
      if (!sameSecret(req.headers['x-practice-secret'], secret)) return void res.writeHead(401).end();
      readBody(req)
        .then((b) =>
          route
            ? route(b)
            : serial<object>(() =>
                path === '/practice/lease'
                  ? desk.lease(address(b.owner))
                  : desk.dump(b.mint, b.stage === 'rest' ? 'rest' : 'start').then((signatures) => ({ signatures })),
              ),
        )
        .then((out) => {
          o.log({ event: path, ok: true });
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out, bigints));
        })
        .catch((e: unknown) => {
          o.log({ event: path, error: String(e).slice(0, 300) });
          res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e).slice(0, 200) }));
        });
      return;
    }
    const { last } = o.status;
    const fresh = last !== null && now() - Date.parse(last.at) < Math.max(30_000, o.intervalMs * 10);
    if (path === '/health') {
      res.writeHead(fresh ? 200 : 503).end(fresh ? 'ok' : 'stale');
    } else if (path === '/status') {
      const body = { cluster: o.cluster, keeper: o.keeper, last, lastError: o.status.lastError, canary: o.status.canary };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body, bigints));
    } else {
      res.writeHead(404).end();
    }
  };
}
