// The one main screen: what is guarded on devnet (the beta runs there for
// now) in the orange block with plain facts under it, then your tokens, each
// one a tap from its guard, the receipts, and "Revoke all" always in reach on
// the action bar. It also watches the guards, so a sale shows its receipt.
import type { Address } from '@solana/kit'
import { STATUS_TRIPPED } from '@tellslip/sdk'
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { setStatusBarStyle } from 'expo-status-bar'
import { useCallback, useEffect, useRef } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

import { short, units, when } from '@/tellslip/format'
import { useBags, useGuards, useOwner, useRefreshOnFocus, useRevoke, useSaleWatcher } from '@/tellslip/hooks'
import { isQuote, nameOf } from '@/tellslip/market'
import { receipts, welcomed } from '@/tellslip/storage'
import { color, space } from '@/tellslip/theme'
import { blockState, headline } from '@/tellslip/watch'
import {
  ActionBar,
  Block,
  Button,
  Enter,
  Card,
  IconButton,
  Island,
  ListRow,
  Press,
  Section,
  Sheet,
  SkeletonRow,
  Small,
  Strong,
  TokenIcon,
} from '@/tellslip/ui'

const symbolOf = (mint: Address) => nameOf(mint) ?? (isQuote(mint) ? 'practice SOL' : short(mint))

export default function Bags() {
  const { wallet, connected, owner } = useOwner()
  const bags = useBags(owner)
  const guards = useGuards(owner, 5_000)
  const { revoke } = useRevoke()
  useSaleWatcher(owner, guards.data)
  // "Revoke all" from the guard's notification lands here.
  const { revoke: revokeAsked } = useLocalSearchParams<{ revoke?: string }>()
  const asked = useRef(false)
  useEffect(() => {
    if (revokeAsked === '1' && owner && !asked.current) {
      asked.current = true
      void revoke()
    }
  }, [revokeAsked, owner, revoke])
  const insets = useSafeAreaInsets()
  useRefreshOnFocus()
  // Dark icons on the orange block, light ones everywhere else.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('dark')
      return () => setStatusBarStyle('light')
    }, []),
  )

  if (!welcomed()) return <Redirect href="/welcome" />

  const gs = guards.data ?? []
  const byMint = new Map(gs.map((g) => [g.guard.mint as string, g]))
  const head = headline(
    gs.map((g) => g.guard),
    symbolOf,
    (v) => units(v, 6, 0),
  )
  const state = blockState(gs.map((g) => g.guard))
  const history = receipts()
  const tokens = bags.data ?? []
  const loading = !!owner && bags.isLoading

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView
        style={st.scroll}
        contentContainerStyle={st.content}
        refreshControl={
          <RefreshControl
            refreshing={bags.isRefetching || guards.isRefetching}
            onRefresh={() => void Promise.all([bags.refetch(), guards.refetch()])}
            tintColor={color.inkOnBrand}
            colors={[color.brand]}
            progressBackgroundColor={color.surface}
          />
        }
      >
        <Block
          selling={state.selling}
          bar={
            <Island title="Tellslip" cluster="Devnet" trailing={<IconButton name="settings" label="Settings" onPress={() => router.push('/settings')} />} />
          }
          label={state.label}
          amount={head.amount}
          unit={head.unit}
          facts={state.facts}
        />

        <Sheet bottom={insets.bottom}>
          <ActionBar
            actions={[
              { icon: 'storefront', label: 'Market', onPress: () => router.push('/market') },
              {
                icon: 'account-balance-wallet',
                label: connected ? 'Wallet' : 'Connect',
                onPress: () => (connected ? router.push('/settings') : void wallet.connect().catch(() => {})),
              },
              { icon: 'receipt-long', label: 'Receipts', onPress: () => router.push('/receipts') },
              { icon: 'block', label: 'Revoke all', tint: color.tripped, onPress: () => void revoke() },
            ]}
          />

          <View>
            <Section
              title={connected ? 'Tokens in your wallet' : 'Tokens on this phone'}
              action={connected ? undefined : 'Connect wallet'}
              onAction={() => void wallet.connect().catch(() => {})}
            />
            {!connected ? <Small style={st.caption}>Until you connect, coins go to a key kept on this phone.</Small> : null}
            {loading ? (
              <>
                <SkeletonRow />
                <SkeletonRow />
              </>
            ) : null}
            {tokens.map((b, i) => {
              const sym = symbolOf(b.mint)
              const kind = isQuote(b.mint) ? 'sol' : 'other'
              const known = nameOf(b.mint)
              const name = kind === 'sol' ? 'Practice SOL' : (known ?? short(b.mint))
              // Two coins of one name are told apart by their mint.
              const twin = tokens.filter((t) => symbolOf(t.mint) === sym).length > 1
              const sub = kind === 'sol' ? 'SOL on devnet' : known ? `${known} on devnet` : 'Token on devnet'
              const g = byMint.get(b.mint)
              const status = g
                ? g.guard.status === STATUS_TRIPPED
                  ? { text: 'Selling', tint: color.tripped }
                  : { text: 'Guarded', tint: color.armed }
                : kind === 'sol'
                  ? { text: 'Test funds', tint: color.muted }
                  : { text: 'Not guarded', tint: color.muted }
              const open = g
                ? () => router.push({ pathname: '/guard/[address]', params: { address: g.address } })
                : kind === 'other'
                  ? () => router.push({ pathname: '/arm/[mint]', params: { mint: b.mint } })
                  : undefined
              return (
                <Enter key={b.mint} index={i}>
                  <Press label={g ? `Guard on ${sym}` : open ? `Guard ${sym}` : undefined} disabled={!open} onPress={open} style={st.token} pressedStyle={st.tokenPressed}>
                    <TokenIcon kind={kind} symbol={sym} mint={b.mint} market={!!known} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Strong numberOfLines={1}>{name}</Strong>
                      <Small numberOfLines={1}>{twin && known ? `${sub}, ${short(b.mint)}` : sub}</Small>
                    </View>
                    <View style={st.right}>
                      <Strong>{units(b.amount, b.decimals)}</Strong>
                      <Small style={{ color: status.tint }} numberOfLines={1}>
                        {status.text}
                      </Small>
                    </View>
                  </Press>
                </Enter>
              )
            })}
            {owner && !loading && !tokens.length ? (
              <Small style={st.empty}>{bags.error ? 'Could not read your tokens. Pull down to try again.' : 'No tokens here yet.'}</Small>
            ) : null}
          </View>

          {!gs.length ? (
            <Card style={st.hint}>
              <Strong>Try it on devnet</Strong>
              <Small>Get test funds, buy a coin in a devnet pool and guard it. Its insiders start selling on their own a few minutes later, and the guard gets you out. No money needed.</Small>
              <Button label="Open the market" kind="quiet" onPress={() => router.push('/market')} />
            </Card>
          ) : null}

          {history.length > 0 && (
            <View>
              <Section title="Receipts" action="All" onAction={() => router.push('/receipts')} />
              {history.slice(0, 3).map((r) => (
                <ListRow
                  key={`${r.at}-${r.sale}`}
                  icon="receipt-long"
                  tint={color.safe}
                  title={`${units(BigInt(r.proceeds), 9, 4)} ${r.cluster === 'devnet' ? 'practice SOL' : 'SOL'}`}
                  detail={`For ${units(BigInt(r.amount), 6, 0)} ${r.symbol ?? 'PRAC'}, ${when(r.at)}`}
                  onPress={() => router.push({ pathname: '/receipt', params: { ...r, at: String(r.at) } })}
                />
              ))}
            </View>
          )}

          <View>
            <Section title="About" />
            <ListRow icon="help-outline" title="How Tellslip works" detail="The trigger, the floor, what it can never do" onPress={() => router.push('/how')} />
          </View>
        </Sheet>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.brand },
  scroll: { backgroundColor: color.brand },
  content: { flexGrow: 1 },
  token: { flexDirection: 'row', alignItems: 'center', gap: space.m - 4, paddingVertical: space.m - 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  tokenPressed: { opacity: 0.7 },
  right: { alignItems: 'flex-end', gap: 2, maxWidth: '48%' },
  empty: { paddingVertical: space.m },
  caption: { paddingTop: space.xs, paddingBottom: space.xs },
  hint: { borderWidth: 1, borderColor: color.line, borderStyle: 'dashed', backgroundColor: 'transparent' },
})
