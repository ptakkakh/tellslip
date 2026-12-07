import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { url: string; init: RequestInit }
let calls: Call[]
let status: number
/** Statuses for the next calls, before `status`. */
let next: number[]

beforeEach(() => {
  calls = []
  status = 200
  next = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const id = JSON.parse(String(init.body)).id
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: 7 }), { status: next.shift() ?? status, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  vi.useRealTimers()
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

describe('stringify', () => {
  it('writes bigints as exact numbers, beyond what a JS number holds', async () => {
    const { stringify } = await load()
    expect(stringify({ a: 18_446_744_073_709_551_615n, b: [-5n, 0n], c: 'x7', d: 1 })).toBe('{"a":18446744073709551615,"b":[-5,0],"c":"x7","d":1}')
  })
})

describe('rpcFor', () => {
  it('goes through the Worker with the cluster in the path', async () => {
    const { rpcFor } = await load()
    expect(await rpcFor('devnet').getSlot().send()).toBe(7n)
    expect(calls[0].url).toBe('https://tellslip-worker.tellslip-worker.workers.dev/v1/rpc/devnet')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.headers).toEqual({ 'content-type': 'application/json', 'x-install-id': 'install-2' })
    expect(JSON.parse(String(calls[0].init.body)).method).toBe('getSlot')
    await rpcFor('mainnet').getSlot().send()
    expect(calls[1].url).toBe('https://tellslip-worker.tellslip-worker.workers.dev/v1/rpc/mainnet')
  })

  it('sends bigint params as exact numbers', async () => {
    const { rpcFor } = await load()
    expect(await rpcFor('devnet').getBlockTime(530_438_261n).send()).toBe(7n)
    expect(String(calls[0].init.body)).toContain('"params":[530438261]')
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

  it('waits and tries again after a rate limit, doubling the wait', async () => {
    const { rpcFor } = await load()
    vi.useFakeTimers()
    next = [429, 429, 429]
    const got = rpcFor('devnet').getSlot().send()
    const at = async (ms: number, n: number) => {
      await vi.advanceTimersByTimeAsync(ms)
      expect(calls).toHaveLength(n)
    }
    await at(0, 1)
    await at(499, 1)
    await at(1, 2)
    await at(999, 2)
    await at(1, 3)
    await at(1_999, 3)
    await at(1, 4)
    expect(await got).toBe(7n)
    expect(new Set(calls.map((c) => c.init.body)).size).toBe(1)
  })

  it('gives up after five tries, and never retries another refusal', async () => {
    const { RETRIES, rpcFor } = await load()
    expect(RETRIES).toBe(5)
    vi.useFakeTimers()
    status = 429
    const got = rpcFor('devnet').getSlot().send().catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(500 + 1_000 + 2_000 + 4_000 + 7_999)
    expect(calls).toHaveLength(5)
    await vi.advanceTimersByTimeAsync(1)
    expect(await got).toBe('RPC devnet 429')
    expect(calls).toHaveLength(6)

    calls = []
    next = [500]
    status = 200
    await expect(rpcFor('mainnet').getSlot().send()).rejects.toThrow('RPC mainnet 500')
    expect(calls).toHaveLength(1)
  })

  it('points practice, never mainnet, at a local validator when asked', async () => {
    vi.stubEnv('EXPO_PUBLIC_PRACTICE_RPC', 'http://10.0.2.2:8899')
    const { rpcFor } = await load()
    await rpcFor('devnet').getSlot().send()
    expect(calls[0].url).toBe('http://10.0.2.2:8899')
    await rpcFor('mainnet').getSlot().send()
    expect(calls[1].url).toBe('https://tellslip-worker.tellslip-worker.workers.dev/v1/rpc/mainnet')
  })
})
