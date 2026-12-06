// The tick loop: one tick every interval, a longer pause after a failure, and
// the outcome kept in `status` for `/health` and `/status`.
import type { Status } from './server';
import type { TickResult } from './tick';

export type LoopOptions = {
  tick: () => Promise<TickResult>;
  status: Status;
  intervalMs: number;
  log: (line: Record<string, unknown>) => void;
  stopped: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/** Pause after a failed tick, so a broken RPC is not hammered. */
export const FAILURE_PAUSE_MS = 10_000;

export async function runTicks(o: LoopOptions): Promise<void> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  while (!o.stopped()) {
    const started = now();
    let wait = o.intervalMs;
    try {
      const r = await o.tick();
      o.status.last = { ...r, at: new Date(now()).toISOString() };
      o.status.lastError = null;
      if (r.sent || r.errors) o.log({ event: 'tick', ...r });
    } catch (e) {
      o.status.lastError = String(e).slice(0, 500);
      o.log({ event: 'tick_failed', error: o.status.lastError });
      wait = Math.max(o.intervalMs, FAILURE_PAUSE_MS);
    }
    await sleep(Math.max(0, wait - (now() - started)));
  }
}
