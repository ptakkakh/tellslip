// The one main screen, on devnet for the beta: the header, what is guarded as
// one big number with a sentence and the time bar under it, the main actions as
// tiles ("Revoke all" always in reach), your tokens, each a tap from its guard,
// and the slips. It also watches the guards, so a sale shows its slip.
import { useQuery } from '@tanstack/react-query'
import type { Address } from '@solana/kit'
import { STATUS_TRIPPED } from '@tellslip/sdk'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

import { short, units, when } from '@/tellslip/format'
import { CLUSTER, useBags, useGuards, useOwner, useRefreshOnFocus, useRevoke, useSaleWatcher } from '@/tellslip/hooks'
import { isQuote, nameOf } from '@/tellslip/market'
import { rpcFor } from '@/tellslip/rpc'
import { receipts, welcomed } from '@/tellslip/storage'
import { color, font, space } from '@/tellslip/theme'
import { guardBar, headline, homeLine, progress, watchedNow } from '@/tellslip/watch'
import {
  ActionBar,
  AppHeader,
  Body,
  Button,
  Display,
  Enter,
  Hero,
  HeroSkeleton,
  IconButton,
  ListRow,
  Press,
  Section,
  SkeletonRow,
  Small,
  Strong,
  TimeBar,
  TokenIcon,
} from '@/tellslip/ui'

const symbolOf = (mint: Address) => nameOf(mint) ?? (isQuote(mint) ? 'practice SOL' : short(mint))

export default function Home() {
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

  const gs = guards.data ?? []
  const list = gs.map((g) => g.guard)
  // With one guard, the sentence says how close its trigger is.
  const one = list.length === 1 ? list[0] : undefined
  const now = useQuery({
    queryKey: ['watched', gs[0]?.address],
    queryFn: () => watchedNow(rpcFor(CLUSTER), one!),
    enabled: !!one,
    refetchInterval: 5_000,
  })

  if (!welcomed()) return <Redirect href="/welcome" />

  const byMint = new Map(gs.map((g) => [g.guard.mint as string, g]))
  const head = headline(list, symbolOf, (v) => units(v, 6, 0))
  const line = homeLine(list, one && now.data ? progress(one.watched, now.data) : undefined)
  const bar = guardBar(list)
  const history = receipts()
  const tokens = bags.data ?? []
  const loading = !!owner && bags.isLoading
  const firstLoad = !!owner && guards.isLoading

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <AppHeader cluster="Devnet" trailing={<IconButton name="settings" label="Settings" onPress={() => router.push('/settings')} />} />
      <ScrollView
        contentContainerStyle={[st.content, { paddingBottom: space.l + insets.bottom }]}
        refreshControl={
          <RefreshControl
            refreshing={bags.isRefetching || guards.isRefetching}
            onRefresh={() => void Promise.all([bags.refetch(), guards.refetch()])}
            tintColor={color.text}
            colors={[color.text]}
            progressBackgroundColor={color.raised}
          />
        }
      >
        {firstLoad ? (
          <View style={st.hero}>
            <HeroSkeleton />
          </View>
        ) : bar ? (
          <View style={st.hero}>
            <Hero amount={head.amount} unit={head.unit} line={line} />
            <TimeBar fill={bar.fill} tone={bar.tone} left={bar.left} right={bar.right} />
          </View>
        ) : (
          <View style={st.hero}>
            <Display>Nothing armed</Display>
            <Body style={st.calm}>Buy a coin on the market, then guard it.</Body>
            <Button label="Open the market" icon="storefront" onPress={() => router.push('/market')} />
          </View>
        )}

        <ActionBar
          actions={[
            { icon: 'storefront', label: 'Market', onPress: () => router.push('/market') },
            {
              icon: 'account-balance-wallet',
              label: connected ? 'Wallet' : 'Connect',
              onPress: () => (connected ? router.push('/settings') : void wallet.connect().catch(() => {})),
            },
            { icon: 'receipt-long', label: 'Slips', onPress: () => router.push('/receipts') },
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
                : { text: 'Guard it', tint: color.text }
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
                    <Small style={{ color: status.tint, fontFamily: font.bodyBold }} numberOfLines={1}>
                      {status.text}
                    </Small>
                  </View>
                </Press>
              </Enter>
            )
          })}
          {owner && !loading && !tokens.length ? (
            <Small style={st.empty}>{bags.error ? 'Could not read your tokens. Pull down to try again.' : 'No tokens here yet. Get test funds on the market.'}</Small>
          ) : null}
        </View>

        {history.length > 0 && (
          <View>
            <Section title="Slips" action="All" onAction={() => router.push('/receipts')} />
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
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.l - 4, paddingTop: space.m, gap: space.l + 4 },
  hero: { gap: space.l - 4, paddingBottom: space.xs },
  calm: { color: color.text2, marginTop: -space.s },
  token: { flexDirection: 'row', alignItems: 'center', gap: space.m - 4, paddingVertical: space.m - 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  tokenPressed: { opacity: 0.7 },
  right: { alignItems: 'flex-end', gap: 2, maxWidth: '48%' },
  empty: { paddingVertical: space.m },
  caption: { paddingTop: space.xs, paddingBottom: space.xs },
})
