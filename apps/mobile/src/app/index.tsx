// The one main screen: what is guarded on devnet (the beta runs there for
// now) in the orange block, its state on the belt under it, then your tokens,
// the receipts, and "Revoke all" always in reach.
import type { Address } from '@solana/kit'
import { STATUS_TRIPPED } from '@tellslip/sdk'
import { Redirect, router, useFocusEffect } from 'expo-router'
import { setStatusBarStyle } from 'expo-status-bar'
import { useCallback } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { short, units, when } from '@/tellslip/format'
import { useBags, useGuards, useOwner, useRefreshOnFocus, useRevoke } from '@/tellslip/hooks'
import { practiceMints, practiceQuotes } from '@/tellslip/practice'
import { receipts, welcomed } from '@/tellslip/storage'
import { color, font, radius, space } from '@/tellslip/theme'
import { headline, soonestDays, summary } from '@/tellslip/watch'
import {
  ActionBar,
  Body,
  Button,
  Card,
  ClusterBadge,
  Enter,
  IconButton,
  ListRow,
  Mono,
  Press,
  Section,
  SkeletonRow,
  Small,
  Strong,
  TokenTile,
} from '@/tellslip/ui'

const symbolOf = (mint: Address) => (practiceMints().includes(mint) ? 'PRAC' : practiceQuotes().includes(mint) ? 'practice SOL' : short(mint))

export default function Bags() {
  const { wallet, connected, owner } = useOwner()
  const bags = useBags(owner)
  const guards = useGuards(owner)
  const { revoke, busy } = useRevoke()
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
  const selling = gs.some((g) => g.guard.status === STATUS_TRIPPED)
  const head = headline(
    gs.map((g) => g.guard),
    symbolOf,
    (v) => units(v, 6, 0),
  )
  const days = soonestDays(gs.map((g) => g.guard))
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
        <View style={st.block}>
          <View style={st.bar}>
            <Strong style={st.word}>Tellslip</Strong>
            <ClusterBadge label="Devnet" ink={color.inkOnBrand} />
            <IconButton name="settings" label="Settings" tint={color.inkOnBrand} onPress={() => router.push('/settings')} />
          </View>
          <Small style={st.label}>Guarded now</Small>
          <View style={st.amountLine}>
            <Body style={st.amount}>{head.amount}</Body>
            <Strong style={st.unit}>{head.unit}</Strong>
          </View>
          <View accessibilityLiveRegion="polite" style={[st.belt, selling && st.beltSelling]}>
            <Small style={st.beltText} numberOfLines={1}>
              {summary(gs.map((g) => g.guard))}
            </Small>
            {days !== null ? <Small style={st.beltText}>{days === 1 ? '1 day' : `${days} days`}</Small> : null}
          </View>
        </View>

        <View style={st.sheet}>
          <ActionBar
            actions={[
              { icon: 'science', label: 'Practice', onPress: () => router.push('/practice') },
              {
                icon: 'account-balance-wallet',
                label: connected ? 'Wallet' : 'Connect',
                onPress: () => (connected ? router.push('/settings') : void wallet.connect().catch(() => {})),
              },
              { icon: 'receipt-long', label: 'Receipts', onPress: () => router.push('/receipts') },
            ]}
          />

          <View>
            <Section title={connected ? 'Tokens in your wallet' : 'Tokens on this phone'} />
            {loading ? (
              <>
                <SkeletonRow />
                <SkeletonRow />
              </>
            ) : null}
            {tokens.map((b, i) => {
              const sym = symbolOf(b.mint)
              const g = byMint.get(b.mint)
              const practice = practiceMints().includes(b.mint)
              const paid = practiceQuotes().includes(b.mint)
              const status = g
                ? g.guard.status === STATUS_TRIPPED
                  ? { text: 'Selling', tint: color.tripped }
                  : { text: 'Guarded', tint: color.armed }
                : practice
                  ? { text: 'Not guarded', tint: color.muted }
                  : paid
                    ? { text: 'Paid out by your practice guards', tint: color.muted }
                    : { text: 'Guards open with mainnet', tint: color.muted }
              const open = g
                ? () => router.push({ pathname: '/guard/[address]', params: { address: g.address } })
                : practice
                  ? () => router.push('/practice')
                  : undefined
              return (
                <Enter key={b.mint} index={i}>
                  <Press label={g ? `Guard on ${sym}` : practice ? `Guard ${sym}` : undefined} disabled={!open} onPress={open} style={st.token} pressedStyle={st.tokenPressed}>
                    <TokenTile text={paid ? 'SOL' : sym} tint={g ? color.brand : color.text2} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Strong numberOfLines={1}>{sym}</Strong>
                      <Mono style={st.mint}>{short(b.mint)}</Mono>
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
            {!connected ? (
              <ListRow icon="account-balance-wallet" title="Connect wallet" detail="Until then, practice coins go to a key kept on this phone." onPress={() => void wallet.connect().catch(() => {})} />
            ) : null}
          </View>

          {!gs.length ? (
            <Card style={st.hint}>
              <Strong>Try a practice guard</Strong>
              <Small>Get a practice coin on devnet, arm a guard on it, make its insiders sell and watch the guard get you out. About two minutes, no money needed.</Small>
              <Button label="Start practice" kind="quiet" onPress={() => router.push('/practice')} />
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
                  detail={`For ${units(BigInt(r.amount), 6, 0)} PRAC, ${when(r.at)}`}
                  onPress={() => router.push({ pathname: '/receipt', params: { ...r, at: String(r.at) } })}
                />
              ))}
            </View>
          )}

          <ListRow icon="help-outline" title="How Tellslip works" detail="The trigger, the floor, what it can never do" onPress={() => router.push('/how')} />
        </View>
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={st.foot}>
        <Button label="Revoke all" kind="danger" busy={busy} onPress={() => void revoke()} />
      </SafeAreaView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.brand },
  scroll: { backgroundColor: color.brand },
  content: { flexGrow: 1 },
  block: { paddingHorizontal: space.m, paddingBottom: space.xl + space.s },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: space.xs },
  word: { flex: 1, fontFamily: font.head, fontSize: 18, color: color.inkOnBrand, letterSpacing: -0.3 },
  label: { marginTop: space.l, color: color.inkOnBrand, opacity: 0.7, fontFamily: font.bodyBold },
  amountLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.s, flexWrap: 'wrap' },
  amount: { fontFamily: font.amount, fontSize: 44, lineHeight: 52, color: color.inkOnBrand, letterSpacing: -1.4, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 18, color: color.inkOnBrand },
  belt: {
    marginTop: space.m,
    backgroundColor: color.brandDeep,
    borderRadius: radius.s,
    paddingHorizontal: space.m - 4,
    paddingVertical: space.s,
    flexDirection: 'row',
    gap: space.s,
    justifyContent: 'space-between',
  },
  beltSelling: { backgroundColor: color.tripped },
  beltText: { color: color.inkOnBrand, fontFamily: font.bodyBold, flexShrink: 1 },
  sheet: {
    flex: 1,
    marginTop: -space.l,
    backgroundColor: color.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space.m,
    paddingTop: space.m + 2,
    paddingBottom: space.l,
    gap: space.l,
  },
  token: { flexDirection: 'row', alignItems: 'center', gap: space.m - 4, paddingVertical: space.m - 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  tokenPressed: { opacity: 0.7 },
  mint: { fontSize: 11.5, color: color.muted },
  right: { alignItems: 'flex-end', gap: 2, maxWidth: '48%' },
  empty: { paddingVertical: space.m },
  hint: { borderWidth: 1, borderColor: color.line, borderStyle: 'dashed', backgroundColor: 'transparent' },
  foot: { backgroundColor: color.bg, paddingHorizontal: space.m, paddingTop: space.s, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
})
