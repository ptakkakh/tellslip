// "You are out": what the guard sold, what it paid, and what holding would
// be worth now. The time is measured on chain, never promised.
import { router, useLocalSearchParams } from 'expo-router'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { explorerTx, short, units, when } from '@/tellslip/format'
import { useRevoke } from '@/tellslip/hooks'
import { color, font, space } from '@/tellslip/theme'
import { Amount, Body, Button, Card, ClusterBadge, Divider, Heading, Icon, Mono, Muted, Row, Small } from '@/tellslip/ui'

export default function Receipt() {
  const p = useLocalSearchParams<{ amount: string; proceeds: string; ifHeld: string; sale: string; seconds: string; cluster: string; at?: string }>()
  const devnet = p.cluster === 'devnet'
  const quote = (v?: string) => `${units(BigInt(v || '0'), 9, 4)} ${devnet ? 'practice SOL' : 'SOL'}`
  const kept = BigInt(p.proceeds || '0') - BigInt(p.ifHeld || '0')
  const { revoke, busy } = useRevoke()
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={st.body}>
        <View style={st.top}>
          <Icon name="check-circle" size={44} tint={color.safe} />
          {devnet ? <ClusterBadge label="Practice on devnet" /> : null}
        </View>
        <View style={{ gap: space.xs }}>
          <Heading style={{ color: color.safe }}>You are out</Heading>
          {p.at ? <Small>{when(Number(p.at))}</Small> : null}
        </View>
        <Card>
          <Small>Paid to your account</Small>
          <Amount>{quote(p.proceeds)}</Amount>
          <Body>for {units(BigInt(p.amount || '0'), 6, 0)} PRAC</Body>
          <Divider />
          <Row label="If you had held" value={quote(p.ifHeld)} />
          <Row label="Kept" value={<Body style={{ fontFamily: font.bodyBold, color: kept > 0n ? color.safe : color.text }}>{quote(kept.toString())}</Body>} />
          {p.seconds ? <Row label="On chain" value={`${p.seconds} s from the insiders' sale to yours`} /> : null}
          {p.sale ? <Row label="Sale" value={<Mono selectable>{short(p.sale)}</Mono>} /> : null}
        </Card>
        <Muted>{'Your rule, carried out by a Solana program. "If you had held" is what the same amount would sell for in the pool now.'}</Muted>
        {p.sale ? (
          <Button
            label="View the sale on Solana Explorer"
            kind="plain"
            icon="open-in-new"
            onPress={() => void Linking.openURL(explorerTx(p.sale, devnet ? 'devnet' : 'mainnet'))}
          />
        ) : null}
      </ScrollView>
      <View style={st.foot}>
        <Button label="Done" onPress={() => router.replace('/')} />
        <Button label="Revoke all" kind="danger" busy={busy} onPress={() => void revoke()} />
      </View>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.m, paddingTop: space.l, paddingBottom: space.l, gap: space.m },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  foot: { paddingHorizontal: space.m, gap: space.xs },
})
