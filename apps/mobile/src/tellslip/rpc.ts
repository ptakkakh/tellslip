// JSON-RPC with the cluster named in every call. Mainnet and devnet go
// through the Worker; a development build may point practice at a local
// validator with EXPO_PUBLIC_PRACTICE_RPC.
import {
  type Rpc,
  type RpcTransport,
  type SolanaRpcApi,
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
} from '@solana/kit'

import { installId } from './storage'
import { WORKER_URL } from './worker'

export type Cluster = 'mainnet' | 'devnet'

/**
 * JSON with bigints written as exact numbers, as Kit's own transport does:
 * slots and amounts in the params are bigints, which JSON.stringify refuses.
 */
export function stringify(value: unknown): string {
  return JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? `__bigint__${v}` : v)).replace(/"__bigint__(-?\d+)"/g, '$1')
}

/** Tries after a rate limit (HTTP 429): 0.5, 1, 2, 4 and 8 seconds apart. */
export const RETRIES = 5

function workerTransport(cluster: Cluster): RpcTransport {
  return (async ({ payload }: { payload: unknown }) => {
    for (let i = 0; ; i++) {
      const res = await fetch(`${WORKER_URL}/v1/rpc/${cluster}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-install-id': installId() },
        body: stringify(payload),
      })
      if (res.status === 429 && i < RETRIES) {
        await new Promise((r) => setTimeout(r, 500 * 2 ** i))
        continue
      }
      if (!res.ok) throw new Error(`RPC ${cluster} ${res.status}`)
      return res.json()
    }
  }) as RpcTransport
}

const cache = new Map<string, Rpc<SolanaRpcApi>>()

export function rpcFor(cluster: Cluster): Rpc<SolanaRpcApi> {
  const local = cluster === 'devnet' ? process.env.EXPO_PUBLIC_PRACTICE_RPC : undefined
  const key = `${cluster}:${local ?? ''}`
  let rpc = cache.get(key)
  if (!rpc) {
    rpc = createSolanaRpcFromTransport(local ? createDefaultRpcTransport({ url: local }) : workerTransport(cluster))
    cache.set(key, rpc)
  }
  return rpc
}
