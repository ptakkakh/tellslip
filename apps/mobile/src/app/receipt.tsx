// "You are out", printed as a slip: what the guard sold, what it paid, and
// what holding would be worth now. The slip feeds out line by line and the
// stamp lands last. The time is measured on chain, never promised.
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { explorerTx, short, units, when } from '@/tellslip/format'
import { useRevoke } from '@/tellslip/hooks'
import { Cut, PaperAmount, PaperSmall, Slip, SlipLine, Stamp } from '@/tellslip/slip'
import { color, font, space } from '@/tellslip/theme'
import { Body, Button, Display, Mono, Muted, Small } from '@/tellslip/ui'

export default function Receipt() {
  const p = useLocalSearchParams<{ amount: string; proceeds: string; ifHeld: string; sale: string; seconds: string; cluster: string; at?: string; symbol?: string }>()
  const devnet = p.cluster === 'devnet'
  const unit = devnet ? 'practice SOL' : 'SOL'
  const quote = (v?: string) => units(BigInt(v || '0'), 9, 4)
  const kept = BigInt(p.proceeds || '0') - BigInt(p.ifHeld || '0')
  const [stamped, setStamped] = useState(false)
  const { revoke, busy } = useRevoke()
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={st.body}>
        <View style={st.head}>
          <Display>You are out</Display>
          <Body style={st.lead}>{`Your guard sold ${units(BigInt(p.amount || '0'), 6, 0)} ${p.symbol || 'PRAC'} and paid you.`}</Body>
        </View>
        <Slip print onPrinted={() => setStamped(true)}>
          <View style={st.top}>
            <PaperSmall>{p.at ? `Slip, ${when(Number(p.at))}` : 'Slip'}</PaperSmall>
            <Stamp text="SOLD" show={stamped} />
          </View>
          <PaperAmount>{quote(p.proceeds)}</PaperAmount>
          <PaperSmall>{`${unit} for ${units(BigInt(p.amount || '0'), 6, 0)} ${p.symbol || 'PRAC'}`}</PaperSmall>
          <Cut />
          <SlipLine label="If you had held" value={quote(p.ifHeld)} />
          <SlipLine label="Kept by leaving" value={quote(kept.toString())} tint={kept > 0n ? color.stamp : undefined} />
          {p.seconds ? <SlipLine label="From the trigger" value={`${p.seconds} s`} /> : null}
          {p.sale ? <SlipLine label="Sale" value={<Mono selectable style={st.mono}>{short(p.sale)}</Mono>} /> : null}
          <Cut />
          <PaperSmall style={st.foot}>{devnet ? 'Sold by the Tellslip program, on devnet' : 'Sold by the Tellslip program'}</PaperSmall>
        </Slip>
        <Muted>{'Your rule, carried out by a Solana program. "If you had held" is what the same amount would sell for in the pool now.'}</Muted>
        {devnet ? <Small style={st.note}>Devnet coins have no value.</Small> : null}
        {p.sale ? (
          <Button label="View the sale on Solana Explorer" kind="plain" icon="open-in-new" onPress={() => void Linking.openURL(explorerTx(p.sale, devnet ? 'devnet' : 'mainnet'))} />
        ) : null}
      </ScrollView>
      <View style={st.actions}>
        <Button label="Done" onPress={() => router.replace('/')} />
        <Button label="Revoke all" kind="dangerText" busy={busy} onPress={() => void revoke()} />
      </View>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.l - 4, paddingTop: space.l, paddingBottom: space.l, gap: space.m },
  head: { gap: space.s, marginBottom: space.s },
  lead: { color: color.text2 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
  mono: { color: color.ink },
  foot: { textAlign: 'center', fontSize: 12 },
  note: { fontFamily: font.bodyBold, color: color.text2 },
  actions: { paddingHorizontal: space.l - 4, gap: space.s, paddingTop: space.s },
})
