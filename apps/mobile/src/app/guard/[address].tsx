// One armed guard: what it holds, who it watches and how close each rule of
// the trigger is, read from chain every few seconds. The program decides; this
// screen only shows it.
import { useQuery } from '@tanstack/react-query'
import { CLASS_INSIDER, EARLY_EXITS_NEEDED, EARLY_FALL_BPS, INSIDER_FALL_BPS, STATUS_TRIPPED } from '@tellslip/sdk'
import { router, useLocalSearchParams } from 'expo-router'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { explorerAddress, pctChange, short, units } from '@/tellslip/format'
import { CLUSTER, useGuards, useOwner, useRevoke } from '@/tellslip/hooks'
import { practiceMints } from '@/tellslip/practice'
import { rpcFor } from '@/tellslip/rpc'
import { color, space } from '@/tellslip/theme'
import { daysLeft, progress, ruleLines, watchedNow } from '@/tellslip/watch'
import { Amount, Body, Button, Card, Divider, IconButton, Meter, Mono, Muted, Row, Section, Small, State, Strong, Title } from '@/tellslip/ui'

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

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))
  const bar = (
    <View style={st.bar}>
      <IconButton name="arrow-back" label="Back" onPress={back} />
      <Title>Guard</Title>
    </View>
  )

  if (!g) {
    return (
      <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
        {bar}
        <View style={st.body}>
          <Muted>{guards.isLoading ? 'Reading the guard…' : 'This guard is closed: it sold, expired or was revoked.'}</Muted>
        </View>
      </SafeAreaView>
    )
  }

  const symbol = practiceMints().includes(g.mint) ? 'PRAC' : short(g.mint)
  const p = progress(g.watched, now.data ?? g.watched.map((w) => w.baseline))
  const selling = g.status === STATUS_TRIPPED
  const days = daysLeft(g.expiresAt)
  const lines = ruleLines(p)
  const share = [Number(p.insidersFellBps) / Number(INSIDER_FALL_BPS), p.earlyExits / EARLY_EXITS_NEEDED, Number(p.earlyFellBps) / Number(EARLY_FALL_BPS)]
  const shares = p.insiders > 0 ? share : share.slice(1)

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      {bar}
      <ScrollView contentContainerStyle={st.body}>
        <View style={{ gap: space.xs }}>
          <State label={selling ? 'Selling now' : 'Armed'} tone={selling ? 'tripped' : 'armed'} />
          <Amount>{`${units(g.amount, 6, 0)} ${symbol}`}</Amount>
          <Muted>{selling ? 'The keeper is selling it, at no less than the floor.' : `Watching ${g.watched.length} wallets. Ends in ${days} days unless you revoke it first.`}</Muted>
        </View>

        <Card>
          <Strong>What sets it off</Strong>
          <Small>Any one of these, held for a short while, lets the program sell.</Small>
          {lines.map((l, i) => (
            <View key={l.label} style={{ gap: space.xs, paddingTop: space.s }}>
              <View style={st.between}>
                <Body>{l.label}</Body>
                <Small style={[st.rule, l.near && { color: color.armed }]}>{l.value}</Small>
              </View>
              <Meter value={shares[i] ?? 0} tone={l.near ? 'armed' : 'quiet'} />
            </View>
          ))}
        </Card>

        <View>
          <Section title={`Watched wallets (${g.watched.length})`} />
          {p.rows.map((r, i) => (
            <View key={`${r.account}-${i}`}>
              <View style={st.wallet}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Mono>{short(r.account)}</Mono>
                  <Small>{r.class === CLASS_INSIDER ? 'Insider' : 'Early buyer'}</Small>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Body style={r.changeBps < 0n ? { color: color.tripped } : undefined}>{pctChange(r.changeBps)}</Body>
                  <Small>{`${units(r.now, 6, 0)} of ${units(r.baseline, 6, 0)}`}</Small>
                </View>
              </View>
              <Divider />
            </View>
          ))}
        </View>

        <View>
          <Section title="Limits" />
          <Row label="Sells" value={`Only the ${units(g.amount, 6, 0)} ${symbol} you armed`} />
          <Row label="Floor" value="At least 94% of the fair price, averaged after the trigger" />
          <Row label="Pays to" value={<Mono>{short(g.ownerQuoteAccount)}</Mono>} />
          <Row label="Ends" value={`In ${days} days`} />
        </View>

        <Button label="View on Solana Explorer" kind="plain" icon="open-in-new" onPress={() => void Linking.openURL(explorerAddress(a!, CLUSTER))} />
      </ScrollView>
      <View style={st.foot}>
        <Button
          label="Revoke this guard"
          kind="danger"
          icon="block"
          busy={busy}
          disabled={selling}
          onPress={() =>
            void revoke(entry!.address).then((ok) => {
              if (ok) back()
            })
          }
        />
      </View>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.m, paddingVertical: space.s },
  body: { paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.l, gap: space.l },
  rule: { flexShrink: 1, textAlign: 'right' },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: space.m },
  wallet: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s + 2 },
  foot: { paddingHorizontal: space.m, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
})
