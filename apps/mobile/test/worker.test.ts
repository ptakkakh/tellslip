import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { url: string; init: RequestInit }
let calls: Call[]
let reply: () => Response

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (calls.push({ url, init }), reply()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

// A fresh module graph each time, so the env is read again; the install id
// goes into that graph's storage.
async function load() {
  ;(await import('../src/tellslip/storage')).storage.set('install-id', 'install-1')
  return import('../src/tellslip/worker')
}

describe('worker', () => {
  it('uses the configured Worker, else the public one', async () => {
    expect((await load()).WORKER_URL).toBe('https://tellslip-worker.tellslip-worker.workers.dev')
    vi.resetModules()
    vi.stubEnv('EXPO_PUBLIC_WORKER_URL', 'http://10.0.2.2:8787')
    expect((await load()).WORKER_URL).toBe('http://10.0.2.2:8787')
  })

  it('GETs without a body and names the install', async () => {
    const { worker } = await load()
    reply = () => new Response(JSON.stringify({ ok: 1 }))
    expect(await worker('/v1/x')).toEqual({ ok: 1 })
    expect(calls[0].url).toBe('https://tellslip-worker.tellslip-worker.workers.dev/v1/x')
    expect(calls[0].init).toEqual({ method: 'GET', headers: { 'x-install-id': 'install-1' }, body: undefined })
  })

  it('POSTs a JSON body, or uses the method given', async () => {
    const { worker } = await load()
    reply = () => new Response('')
    expect(await worker('/v1/y', { body: { a: 1 } })).toEqual({})
    expect(calls[0].init).toEqual({ method: 'POST', headers: { 'x-install-id': 'install-1', 'content-type': 'application/json' }, body: '{"a":1}' })
    await worker('/v1/z', { method: 'DELETE' })
    expect(calls[1].init.method).toBe('DELETE')
  })

  it("throws the Worker's error with its status", async () => {
    const { worker, WorkerError } = await load()
    reply = () => new Response(JSON.stringify({ error: 'Too many' }), { status: 429 })
    const e = await worker('/v1/x').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(WorkerError)
    expect(e).toMatchObject({ status: 429, message: 'Too many' })
    reply = () => new Response('', { status: 503 })
    await expect(worker('/v1/x')).rejects.toMatchObject({ status: 503, message: 'Worker 503' })
  })

  it('asks CoinGecko through the proxy path', async () => {
    const { coingecko } = await load()
    const fact = { data: { n: 1 }, fetched_at: '2026-12-06T10:00:00Z', attribution: 'CoinGecko' }
    reply = () => new Response(JSON.stringify(fact))
    expect(await coingecko('onchain/x')).toEqual(fact)
    expect(calls[0].url).toBe('https://tellslip-worker.tellslip-worker.workers.dev/v1/cg/onchain/x')
  })
})
