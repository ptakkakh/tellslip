// The one main screen: your bags on devnet (the beta runs there for now), the
// guards on them, the receipts, and "Revoke all" always in reach.
import type { Address } from '@solana/kit'
import { STATUS_TRIPPED } from '@tellslip/sdk'
import { Redirect, router } from 'expo-router'
import { RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { short, units, when } from '@/tellslip/format'
import { useBags, useGuards, useOwner, useRefreshOnFocus, useRevoke } from '@/tellslip/hooks'
import { practiceMints, practiceQuotes } from '@/tellslip/practice'
import { receipts, welcomed } from '@/tellslip/storage'
import { color, space } from '@/tellslip/theme'
import { daysLeft, summary } from '@/tellslip/watch'
import {
  Body,
  Button,
  Card,
  ClusterBadge,
  Heading,
  IconButton,
  ListRow,
  Mark,
  Muted,
  Section,
  Small,
  State,
  Strong,
  Title,
  TokenTile,
} from '@/tellslip/ui'

const symbolOf = (mint: Address) => (practiceMints().includes(mint) ? 'PRAC' : practiceQuotes().includes(mint) ? 'practice SOL' : short(mint))

export default function Bags() {
  const { wallet, connected, owner } = useOwner()
  const bags = useBags(owner)
  const guards = useGuards(owner)
  const { revoke, busy } = useRevoke()
  useRefreshOnFocus()

  if (!welcomed()) return <Redirect href="/welcome" />

  const gs = guards.data ?? []
  const guarded = new Set(gs.map((g) => g.guard.mint))
  const free = (bags.data ?? []).filter((b) => !guarded.has(b.mint))
  const history = receipts()
  const selling = gs.some((g) => g.guard.status === STATUS_TRIPPED)

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.bar}>
        <Mark size={30} />
        <Title style={{ flex: 1 }}>Tellslip</Title>
        <ClusterBadge label="Devnet" />
        <IconButton name="settings" label="Settings" onPress={() => router.push('/settings')} />
      </View>

      <ScrollView
        contentContainerStyle={st.body}
        refreshControl={
          <RefreshControl
            refreshing={bags.isRefetching || guards.isRefetching}
            onRefresh={() => void Promise.all([bags.refetch(), guards.refetch()])}
            tintColor={color.brand}
            colors={[color.inkOnBrand]}
            progressBackgroundColor={color.brand}
          />
        }
      >
        <View style={{ gap: space.xs }}>
          <Heading>Your bags</Heading>
          <State label={summary(gs.map((g) => g.guard))} tone={selling ? 'tripped' : gs.length ? 'armed' : 'quiet'} />
        </View>

        {gs.length > 0 && (
          <View style={st.group}>
            <Section title="Guards" />
            {gs.map(({ address: a, guard: g }) => (
              <Card key={a} label={`Guard on ${symbolOf(g.mint)}`} onPress={() => router.push({ pathname: '/guard/[address]', params: { address: a } })}>
                <View style={st.line}>
                  <TokenTile text={symbolOf(g.mint)} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Strong>{`${units(g.amount, 6, 0)} ${symbolOf(g.mint)}`}</Strong>
                    <Small>{`Watching ${g.watched.length} wallets, ${daysLeft(g.expiresAt)} days left`}</Small>
                  </View>
                  <State label={g.status === STATUS_TRIPPED ? 'Selling' : 'Armed'} tone={g.status === STATUS_TRIPPED ? 'tripped' : 'armed'} />
                </View>
              </Card>
            ))}
          </View>
        )}

        <View style={st.group}>
          <Section title={connected ? 'Tokens in your wallet' : 'Tokens on this phone'} />
          {free.map((b) => {
            const practice = practiceMints().includes(b.mint)
            const paid = practiceQuotes().includes(b.mint)
            return (
              <Card key={b.mint}>
                <View style={st.line}>
                  <TokenTile text={paid ? 'SOL' : symbolOf(b.mint)} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Strong>{`${units(b.amount, b.decimals)} ${symbolOf(b.mint)}`}</Strong>
                    <Small>{practice ? 'Practice coin, not guarded' : paid ? 'Paid out by your practice guards' : 'Guards on other coins open with mainnet'}</Small>
                  </View>
                  {paid ? null : (
                    <Switch
                      accessibilityLabel={`Guard ${symbolOf(b.mint)}`}
                      value={false}
                      disabled={!practice}
                      trackColor={{ true: color.armed, false: color.line }}
                      thumbColor={practice ? color.text : color.muted}
                      onValueChange={() => router.push('/practice')}
                    />
                  )}
                </View>
              </Card>
            )
          })}
          {!connected && (
            <Card>
              <Body>Connect your wallet to see your tokens and guard them.</Body>
              <Small>Until then, practice coins go to a key kept on this phone.</Small>
              <Button label="Connect wallet" kind="quiet" icon="account-balance-wallet" onPress={() => void wallet.connect().catch(() => {})} />
            </Card>
          )}
          {owner && !free.length && !gs.length ? (
            <Muted>{bags.isLoading ? 'Reading your tokens…' : bags.error ? 'Could not read your tokens. Pull down to try again.' : 'No tokens here yet.'}</Muted>
          ) : null}
        </View>

        <Card>
          <Title>Practice guard</Title>
          <Body>Get a practice coin on devnet, arm a guard on it, make its insiders sell and watch the guard get you out.</Body>
          <Small>About two minutes. No money needed.</Small>
          <Button label="Start practice" kind={gs.length ? 'quiet' : 'main'} onPress={() => router.push('/practice')} />
        </Card>

        {history.length > 0 && (
          <View>
            <Section title="Receipts" />
            {history.slice(0, 5).map((r) => (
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
      </ScrollView>

      <View style={st.foot}>
        <Button label="Revoke all" kind="danger" icon="block" busy={busy} onPress={() => void revoke()} />
      </View>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.s + 2, paddingHorizontal: space.m, paddingVertical: space.s },
  body: { paddingHorizontal: space.m, paddingTop: space.m, paddingBottom: space.l, gap: space.l },
  group: { gap: space.s },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  foot: { paddingHorizontal: space.m, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
})
