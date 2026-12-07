// The one main screen: your bags on devnet (the beta runs there for now), each
// with its protection state, and "Revoke all" always in reach.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type Address, address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Alert, FlatList, StyleSheet, Switch, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { STATUS_TRIPPED, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '@tellslip/sdk'

import { units, short } from '@/tellslip/format'
import { guardsOf, revokeAll } from '@/tellslip/guards'
import { ownerOf, practiceMints } from '@/tellslip/practice'
import { type Cluster, rpcFor } from '@/tellslip/rpc'
import type { SignTransactions } from '@/tellslip/send'
import { color, space } from '@/tellslip/theme'
import { Body, Button, Card, Heading, Mono, Muted } from '@/tellslip/ui'

const CLUSTER: Cluster = 'devnet'
type Bag = { mint: Address; amount: bigint; decimals: number }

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

export default function Bags() {
  const wallet = useMobileWallet()
  const owner = wallet.account?.address
  const [revoking, setRevoking] = useState(false)
  const bags = useQuery({ queryKey: ['bags', owner], queryFn: () => bagsOf(owner!), enabled: !!owner })
  const guards = useQuery({ queryKey: ['guards', owner], queryFn: () => guardsOf(rpcFor(CLUSTER), owner!), enabled: !!owner })
  // Back from the practice or the wallet, the balances and guards have changed.
  const qc = useQueryClient()
  useFocusEffect(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['bags'] })
      void qc.invalidateQueries({ queryKey: ['guards'] })
    }, [qc]),
  )
  const guardOf = (mint: Address) => guards.data?.find((g) => g.guard.mint === mint)?.guard

  async function onRevokeAll() {
    if (!owner || !guards.data?.length) {
      Alert.alert('Nothing to revoke', 'You have no armed guard.')
      return
    }
    setRevoking(true)
    try {
      const o = await ownerOf({ address: owner, sign: wallet.signTransactions as SignTransactions })
      await o.send([await revokeAll(o.signer, guards.data)])
      await guards.refetch()
    } catch (e) {
      Alert.alert('Revoke all did not go through', e instanceof Error ? e.message : String(e))
    } finally {
      setRevoking(false)
    }
  }

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.head}>
        <Heading>Your bags</Heading>
        {owner ? <Mono>{short(owner)}</Mono> : null}
      </View>

      <Card style={st.practice}>
        <Body>See a guard sell on devnet with a practice coin. No wallet and no money needed.</Body>
        <Button label="Practice guard" onPress={() => router.push('/practice')} />
      </Card>

      {!owner ? (
        <View style={st.empty}>
          <Body>Connect your wallet to see your tokens and guard them.</Body>
          <Button label="Connect wallet" kind="plain" onPress={() => void wallet.connect().catch(() => {})} />
        </View>
      ) : (
        <FlatList
          data={bags.data ?? []}
          keyExtractor={(b) => b.mint}
          refreshing={bags.isFetching}
          onRefresh={() => void Promise.all([bags.refetch(), guards.refetch()])}
          contentContainerStyle={{ gap: space.s, paddingBottom: space.l }}
          ListEmptyComponent={<Muted>{bags.isLoading ? 'Reading your tokens…' : bags.error ? 'Could not read your tokens.' : 'No tokens in this wallet.'}</Muted>}
          renderItem={({ item }) => {
            const g = guardOf(item.mint)
            const practice = practiceMints().includes(item.mint)
            const state = g ? (g.status === STATUS_TRIPPED ? 'Selling' : 'Armed') : practice ? 'Practice coin, not guarded' : 'Guards on other coins open with mainnet'
            return (
              <Card style={st.bag}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Body>{units(item.amount, item.decimals)}</Body>
                  <Mono>{short(item.mint)}</Mono>
                  <Muted style={g ? { color: g.status === STATUS_TRIPPED ? color.tripped : color.armed } : undefined}>{state}</Muted>
                </View>
                <Switch
                  accessibilityLabel={`Guard ${short(item.mint)}`}
                  value={!!g}
                  disabled={!practice && !g}
                  trackColor={{ true: color.armed, false: color.line }}
                  thumbColor={color.text}
                  onValueChange={() => router.push({ pathname: '/practice' })}
                />
              </Card>
            )
          }}
        />
      )}

      <Button label="Revoke all" kind="danger" busy={revoking} onPress={() => void onRevokeAll()} />
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.m, gap: space.m },
  head: { paddingTop: space.m, gap: space.xs },
  practice: { gap: space.m },
  empty: { gap: space.m, paddingVertical: space.l },
  bag: { flexDirection: 'row', alignItems: 'center', gap: space.m },
})
