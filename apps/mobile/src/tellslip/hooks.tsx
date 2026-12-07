// Screen state shared by the bags list, a guard and the settings: whose
// tokens we show, their guards and bags, and "Revoke all". The logic they
// call lives in the tested modules next to this; the screens are covered by
// the Maestro flows.
import { type Address, address } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '@tellslip/sdk'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'

import { guardsOf, revokeAll } from './guards'
import { friendly, showNotice } from './notice'
import { haptic } from './notify'
import { ownerOf, sessionKey } from './practice'
import { type Cluster, rpcFor } from './rpc'
import type { SignTransactions } from './send'

/** The beta runs on devnet for now; every call names it. */
export const CLUSTER: Cluster = 'devnet'

export type Bag = { mint: Address; amount: bigint; decimals: number }

async function bagsOf(owner: Address): Promise<Bag[]> {
  const rpc = rpcFor(CLUSTER)
  const lists = await Promise.all(
    [TOKEN_PROGRAM, TOKEN_2022_PROGRAM].map((programId) =>
      rpc.getTokenAccountsByOwner(owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }).send(),
    ),
  )
  return lists
    .flatMap((l) => l.value)
    .map((a) => {
      const info = (a.account.data as unknown as { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } }).parsed.info
      return { mint: address(info.mint), amount: BigInt(info.tokenAmount.amount), decimals: info.tokenAmount.decimals }
    })
    .filter((b) => b.amount > 0n)
}

/**
 * Whose tokens the app shows: the connected wallet, or without one the
 * practice key kept on this phone, so a practice guard shows up either way.
 */
export function useOwner() {
  const wallet = useMobileWallet()
  const connected = wallet.account?.address
  const key = useQuery({ queryKey: ['session-key'], queryFn: async () => (await sessionKey()).address, staleTime: Infinity })
  const owner = connected ?? key.data
  const ownerNow = () => ownerOf(connected ? { address: connected, sign: wallet.signTransactions as SignTransactions } : undefined)
  return { wallet, connected, owner, practiceKey: key.data, ownerNow }
}

export function useGuards(owner?: Address, refetchInterval: number | false = 10_000) {
  return useQuery({ queryKey: ['guards', owner], queryFn: () => guardsOf(rpcFor(CLUSTER), owner!), enabled: !!owner, refetchInterval })
}

export function useBags(owner?: Address) {
  return useQuery({ queryKey: ['bags', owner], queryFn: () => bagsOf(owner!), enabled: !!owner })
}

/** Back on a screen after the practice or the wallet, balances and guards have changed. */
export function useRefreshOnFocus() {
  const qc = useQueryClient()
  useFocusEffect(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['bags'] })
      void qc.invalidateQueries({ queryKey: ['guards'] })
    }, [qc]),
  )
}

/** "Revoke all", or one guard: closes the guards and revokes their approvals in one transaction. */
export function useRevoke() {
  const { owner, ownerNow } = useOwner()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function revoke(only?: Address): Promise<boolean> {
    if (!owner) return false
    setBusy(true)
    try {
      const o = await ownerNow()
      const all = await guardsOf(rpcFor(CLUSTER), o.signer.address)
      const gs = only ? all.filter((g) => g.address === only) : all
      if (!gs.length) {
        showNotice({ title: 'Nothing to revoke', body: 'You have no armed guard.', tone: 'info' })
        return false
      }
      await o.send([await revokeAll(o.signer, gs)])
      await qc.invalidateQueries({ queryKey: ['guards'] })
      await qc.invalidateQueries({ queryKey: ['bags'] })
      showNotice({ title: gs.length === 1 ? 'Guard revoked' : 'Guards revoked', body: 'The approval is gone from your wallet.', tone: 'safe' })
      return true
    } catch (e) {
      void haptic.refused()
      showNotice({ title: 'Revoke did not go through', body: friendly(e), tone: 'error' })
      return false
    } finally {
      setBusy(false)
    }
  }
  return { revoke, busy }
}
