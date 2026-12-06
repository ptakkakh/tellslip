// "You are out": what the guard sold, what it paid, and what holding would
// be worth now. The time is measured on chain, never promised.
import { router, useLocalSearchParams } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { short, units } from '@/tellslip/format'
import { color, font, space } from '@/tellslip/theme'
import { Amount, Body, Button, Card, Heading, Mono, Muted, Row } from '@/tellslip/ui'

export default function Receipt() {
  const p = useLocalSearchParams<{ amount: string; proceeds: string; ifHeld: string; sale: string; seconds: string; cluster: string }>()
  const quote = (v?: string) => `${units(BigInt(v || '0'), 9, 4)} ${p.cluster === 'devnet' ? 'practice SOL' : 'SOL'}`
  const kept = BigInt(p.proceeds || '0') - BigInt(p.ifHeld || '0')
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      {p.cluster === 'devnet' ? <Muted style={{ paddingTop: space.m }}>Practice on devnet</Muted> : null}
      <View style={st.body}>
        <Heading style={{ color: color.safe }}>You are out</Heading>
        <Card>
          <Amount>{quote(p.proceeds)}</Amount>
          <Body>for {units(BigInt(p.amount || '0'), 6, 0)} PRAC</Body>
          <Row label="If you had held" value={quote(p.ifHeld)} />
          <Row label="Kept" value={<Body style={{ fontFamily: font.bodyBold }}>{quote(kept.toString())}</Body>} />
          {p.seconds ? <Row label="On chain" value={`${p.seconds} s from the insiders' sale to yours`} /> : null}
          {p.sale ? <Row label="Sale" value={<Mono selectable>{short(p.sale)}</Mono>} /> : null}
        </Card>
        <Muted>Your rule, carried out by a Solana program.</Muted>
      </View>
      <Button label="Done" onPress={() => router.replace('/')} />
      <Button label="Revoke all" kind="danger" onPress={() => router.replace('/practice')} />
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.m, gap: space.s },
  body: { flex: 1, gap: space.m, paddingTop: space.m },
})
