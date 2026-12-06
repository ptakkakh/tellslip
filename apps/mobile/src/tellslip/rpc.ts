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

function workerTransport(cluster: Cluster): RpcTransport {
  return (async ({ payload }: { payload: unknown }) => {
    const res = await fetch(`${WORKER_URL}/v1/rpc/${cluster}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-install-id': installId() },
      body: JSON.stringify(payload),
    })
    if (!res.ok) throw new Error(`RPC ${cluster} ${res.status}`)
    return res.json()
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
