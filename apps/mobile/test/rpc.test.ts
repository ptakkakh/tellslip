import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { url: string; init: RequestInit }
let calls: Call[]
let status: number

beforeEach(() => {
  calls = []
  status = 200
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const id = JSON.parse(String(init.body)).id
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: 7 }), { status, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

// A fresh module graph each time, so the env is read again; the install id
// goes into that graph's storage.
async function load() {
  ;(await import('../src/tellslip/storage')).storage.set('install-id', 'install-2')
  return import('../src/tellslip/rpc')
}

describe('rpcFor', () => {
  it('goes through the Worker with the cluster in the path', async () => {
    const { rpcFor } = await load()
    expect(await rpcFor('devnet').getSlot().send()).toBe(7n)
    expect(calls[0].url).toBe('https://tellslip-worker.workers.dev/v1/rpc/devnet')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.headers).toEqual({ 'content-type': 'application/json', 'x-install-id': 'install-2' })
    expect(JSON.parse(String(calls[0].init.body)).method).toBe('getSlot')
    await rpcFor('mainnet').getSlot().send()
    expect(calls[1].url).toBe('https://tellslip-worker.workers.dev/v1/rpc/mainnet')
  })

  it('keeps one client per cluster', async () => {
    const { rpcFor } = await load()
    expect(rpcFor('devnet')).toBe(rpcFor('devnet'))
    expect(rpcFor('devnet')).not.toBe(rpcFor('mainnet'))
  })

  it('names the cluster and status when the Worker refuses', async () => {
    const { rpcFor } = await load()
    status = 502
    await expect(rpcFor('devnet').getSlot().send()).rejects.toThrow('RPC devnet 502')
  })

  it('points practice, never mainnet, at a local validator when asked', async () => {
    vi.stubEnv('EXPO_PUBLIC_PRACTICE_RPC', 'http://10.0.2.2:8899')
    const { rpcFor } = await load()
    await rpcFor('devnet').getSlot().send()
    expect(calls[0].url).toBe('http://10.0.2.2:8899')
    await rpcFor('mainnet').getSlot().send()
    expect(calls[1].url).toBe('https://tellslip-worker.workers.dev/v1/rpc/mainnet')
  })
})
