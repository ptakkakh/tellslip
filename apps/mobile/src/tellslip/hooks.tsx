// Screen state shared by the bags list, a guard and the settings: whose
// tokens we show, their guards and bags, and "Revoke all". The logic they
// call lives in the tested modules next to this; the screens are covered by
// the Maestro flows.
import { type Address, address } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type Guard, STATUS_TRIPPED, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '@tellslip/sdk'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { guardsOf, revokeAll } from './guards'
import { friendly, showNotice } from './notice'
import { units } from './format'
import { nameOf } from './market'
import { haptic, notifyReceipt, notifySelling } from './notify'
import { ownerOf, sessionKey } from './owner'
import { type Cluster, rpcFor } from './rpc'
import type { SignTransactions } from './send'
import { saveReceipt } from './storage'
import { newSales } from './watcher'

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
 * key kept on this phone, so a guard it signed shows up either way.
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

/**
 * Watches the owner's guards for a sale: "Selling" while a guard sells, then
 * the receipt, read from the program's Sold event, as a notification and on
 * screen. Back in the app after a while, the guards are read again at once.
 */
export function useSaleWatcher(owner?: Address, guards?: { address: Address; guard: Guard }[]) {
  const qc = useQueryClient()
  const selling = useRef(new Set<string>())
  useEffect(() => {
    if (!owner || !guards) return
    for (const g of guards) {
      if (g.guard.status !== STATUS_TRIPPED || selling.current.has(g.address)) continue
      selling.current.add(g.address)
      void notifySelling(`${units(g.guard.amount, 6, 0)} ${nameOf(g.guard.mint) ?? 'tokens'}`)
    }
    void newSales(rpcFor(CLUSTER), owner, guards)
      .then(async (sales) => {
        for (const r of sales) {
          saveReceipt(r)
          const params = { ...r, at: String(r.at), symbol: r.symbol ?? '' }
          void haptic.receipt()
          void notifyReceipt({
            proceeds: `${units(BigInt(r.proceeds), 9, 4)} practice SOL`,
            amount: `${units(BigInt(r.amount), 6, 0)} ${r.symbol ?? 'tokens'}`,
            seconds: r.seconds,
            url: `/receipt?${new URLSearchParams(params).toString()}`,
          })
        }
        if (sales.length) {
          await qc.invalidateQueries({ queryKey: ['bags'] })
          const r = sales[0]
          router.push({ pathname: '/receipt', params: { ...r, at: String(r.at), symbol: r.symbol ?? '' } })
        }
      })
      .catch(() => {})
  }, [owner, guards, qc])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void qc.invalidateQueries({ queryKey: ['guards'] })
    })
    return () => sub.remove()
  }, [qc])
}

/** Back on a screen after the market or the wallet, balances and guards have changed. */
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
