// One armed guard, read from chain every few seconds: what it holds, how
// close each rule of the trigger is, who it watches, and its limits. A tick
// warns once a rule nears; a firm buzz when it trips. The program decides;
// this screen only shows it.
import { useQuery } from '@tanstack/react-query'
import { CLASS_INSIDER, EARLY_EXITS_NEEDED, EARLY_FALL_BPS, INSIDER_FALL_BPS, STATUS_TRIPPED } from '@tellslip/sdk'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

import { explorerAddress, pctChange, short, units } from '@/tellslip/format'
import { CLUSTER, useGuards, useOwner, useRevoke } from '@/tellslip/hooks'
import { nameOf } from '@/tellslip/market'
import { haptic } from '@/tellslip/notify'
import { rpcFor } from '@/tellslip/rpc'
import { color, font, radius, space } from '@/tellslip/theme'
import { daysLeft, guardBar, homeLine, progress, ruleLines, watchedNow } from '@/tellslip/watch'
import { Body, Button, Divider, HeroSkeleton, Hero, Meter, Mono, Muted, Row, Section, Small, TimeBar, TopBar } from '@/tellslip/ui'

export default function GuardScreen() {
  const { address: a } = useLocalSearchParams<{ address: string }>()
  const { owner } = useOwner()
  const guards = useGuards(owner, 5_000)
  const entry = guards.data?.find((g) => g.address === a)
  const g = entry?.guard
  const now = useQuery({
    queryKey: ['watched', a],
    queryFn: () => watchedNow(rpcFor(CLUSTER), g!),
    enabled: !!g,
    refetchInterval: 5_000,
  })
  const { revoke, busy } = useRevoke()
  const insets = useSafeAreaInsets()
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))

  const p = g ? progress(g.watched, now.data ?? g.watched.map((w) => w.baseline)) : null
  const lines = p ? ruleLines(p) : []
  const selling = g?.status === STATUS_TRIPPED
  const near = lines.some((l) => l.near)
  // Once each: a warning as a rule nears, a firm buzz as it trips.
  const felt = useRef({ near: false, selling: false })
  useEffect(() => {
    if (near && !felt.current.near) void haptic.near()
    if (selling && !felt.current.selling) void haptic.tripped()
    felt.current = { near: felt.current.near || near, selling: felt.current.selling || selling }
  }, [near, selling])

  if (!g || !p) {
    return (
      <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
        <TopBar onBack={back} title="Guard" />
        <View style={st.body}>
          {guards.isLoading ? <HeroSkeleton /> : <Body style={{ color: color.text2 }}>This guard is closed: it sold, expired or was revoked.</Body>}
        </View>
      </SafeAreaView>
    )
  }

  const symbol = nameOf(g.mint) ?? short(g.mint)
  const days = daysLeft(g.expiresAt)
  const bar = guardBar([g])!
  const share = [Number(p.insidersFellBps) / Number(INSIDER_FALL_BPS), p.earlyExits / EARLY_EXITS_NEEDED, Number(p.earlyFellBps) / Number(EARLY_FALL_BPS)]
  const shares = p.insiders > 0 ? share : share.slice(1)

  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <TopBar onBack={back} title={`Guard on ${symbol}, devnet`} />
      <ScrollView contentContainerStyle={[st.body, { paddingBottom: space.l + insets.bottom }]}>
        <View style={st.hero}>
          <Hero amount={units(g.amount, 6, 0)} unit={symbol} line={homeLine([g], p)} />
          <TimeBar fill={bar.fill} tone={bar.tone} left={selling ? 'Selling now' : 'Guarded'} right={bar.right} />
        </View>

        <View style={{ gap: space.s }}>
          <Section title="What sets it off" />
          <Small>Any one of these, held for a short while, lets the program sell.</Small>
          {lines.map((l, i) => (
            <View key={l.label} style={st.rule}>
              <View style={st.between}>
                <Body style={st.ruleName}>{l.label}</Body>
                <Small style={[st.ruleValue, l.near && { color: color.armed }]}>{l.value}</Small>
              </View>
              <Meter value={shares[i] ?? 0} tone={selling ? 'tripped' : l.near ? 'armed' : 'quiet'} />
            </View>
          ))}
        </View>

        <View>
          <Section title={`Who it watches (${g.watched.length})`} />
          {p.rows.map((r, i) => (
            <View key={`${r.account}-${i}`}>
              <View style={st.wallet}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Mono>{short(r.account)}</Mono>
                  <Small>{r.class === CLASS_INSIDER ? 'Insider' : 'Early buyer'}</Small>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Body style={[st.change, r.changeBps < 0n && { color: color.tripped }]}>{pctChange(r.changeBps)}</Body>
                  <Small>{`${units(r.now, 6, 0)} of ${units(r.baseline, 6, 0)}`}</Small>
                </View>
              </View>
              {i < p.rows.length - 1 ? <Divider /> : null}
            </View>
          ))}
        </View>

        <View style={{ gap: space.s }}>
          <Section title="Limits" />
          <View style={st.limits}>
            <Row label="Sells" value={`Only the ${units(g.amount, 6, 0)} ${symbol} you armed`} />
            <Row label="Floor" value="At least 94% of the fair price, averaged after the trigger" />
            <Row label="Pays to" value={<Mono>{short(g.ownerQuoteAccount)}</Mono>} />
            <Row label="Ends" value={`In ${days} days`} />
          </View>
        </View>

        <Muted>Read from chain every few seconds.</Muted>
        <View style={{ gap: space.xs }}>
          <Button label="View on Solana Explorer" kind="plain" icon="open-in-new" onPress={() => void Linking.openURL(explorerAddress(a!, CLUSTER))} />
          <Button
            label="Revoke this guard"
            kind="dangerText"
            busy={busy}
            disabled={selling}
            onPress={() =>
              void revoke(entry!.address).then((ok) => {
                if (ok) back()
              })
            }
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.l - 4, paddingTop: space.s, gap: space.l + 4 },
  hero: { gap: space.l - 4 },
  rule: { gap: space.s, paddingTop: space.s },
  ruleName: { fontFamily: font.bodyBold },
  ruleValue: { flexShrink: 1, textAlign: 'right' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.m },
  wallet: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s + 4 },
  change: { fontFamily: font.bodyBold, fontVariant: ['tabular-nums'] },
  limits: { backgroundColor: color.surface, borderRadius: radius.l, paddingHorizontal: space.m, paddingVertical: space.s },
})
