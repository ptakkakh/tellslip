// The app talks only to the Worker; it holds every key.
import { installId } from './storage'

export const WORKER_URL = process.env.EXPO_PUBLIC_WORKER_URL ?? 'https://tellslip-worker.tellslip-worker.workers.dev'

export class WorkerError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function worker<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${WORKER_URL}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { 'x-install-id': installId(), ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : {}
  if (!res.ok) throw new WorkerError(res.status, (data as { error?: string }).error ?? `Worker ${res.status}`)
  return data as T
}

/** A CoinGecko fact always comes with its time and source. */
export type Fact<T> = { data: T; fetched_at: string; attribution: string }
export const coingecko = <T>(path: string) => worker<Fact<T>>(`/v1/cg/${path}`)
