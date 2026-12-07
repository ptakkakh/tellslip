// How a guard works, in the words of docs/program.md: the three promises, the
// trigger, the floor, and what arming refuses.
import { router } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { TRUST } from '@/tellslip/format'
import { color, font, space } from '@/tellslip/theme'
import { Body, Card, Icon, IconButton, Muted, Row, Section, Strong, Title } from '@/tellslip/ui'

const STEPS = [
  { n: '1', title: 'Arm', text: 'Pick an amount of a token you hold. Your wallet approves that amount to the Tellslip program for 30 days, and nothing else.' },
  { n: '2', title: 'Watch', text: 'The guard watches up to 12 wallets: the creator, the wallets it funded, the first buyers and large early holders.' },
  { n: '3', title: 'Out', text: 'When they start dumping, the program sells the amount you armed at no less than the floor and pays your own account.' },
]

const PROMISES = [
  { title: 'Only what you armed', text: 'The approval is for the exact amount. The program can move no more and no other token.' },
  { title: 'Only after the trigger', text: 'A sale before the watched wallets dump fails on chain.' },
  { title: 'Only to you', text: 'Proceeds land in your own account in the same transaction.' },
]

export default function How() {
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.bar}>
        <IconButton name="arrow-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Title>How Tellslip works</Title>
      </View>
      <ScrollView contentContainerStyle={st.body}>
        <View style={{ gap: space.m }}>
          {STEPS.map((s) => (
            <View key={s.n} style={st.step}>
              <View style={st.num}>
                <Strong style={{ color: color.inkOnBrand }}>{s.n}</Strong>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Strong>{s.title}</Strong>
                <Muted>{s.text}</Muted>
              </View>
            </View>
          ))}
        </View>

        <Card>
          <Body style={{ fontFamily: font.bodyBold }}>{TRUST}</Body>
          {PROMISES.map((p) => (
            <View key={p.title} style={st.promise}>
              <Icon name="check" size={20} tint={color.safe} />
              <View style={{ flex: 1 }}>
                <Body>{p.title}</Body>
                <Muted>{p.text}</Muted>
              </View>
            </View>
          ))}
        </Card>

        <View>
          <Section title="What sets a guard off" />
          <Row label="Insiders" value="Their summed balance falls 25% below where it was when you armed" />
          <Row label="Early buyers" value="Two of them sell 90% or more, or their summed balance falls 50%" />
          <Row label="Liquidity" value="On Raydium, the pool's LP falls 20%" />
          <Muted>The condition has to hold for a set number of slots, so a brief transfer cannot set it off. These numbers are fixed in the program.</Muted>
        </View>

        <View>
          <Section title="The price floor" />
          <Muted>{"After the trigger the program averages the pool's reserves over several slots and accepts no less than 94% of the fair price for your amount. CoinGecko and oracles play no part in it."}</Muted>
        </View>

        <View>
          <Section title="Arming is refused when" />
          <Muted>The pool is too small or its LP is not burned, the token can still be minted or frozen, or the insiders hold enough to halve the price in one sale. A guard there would only sell into the crash.</Muted>
        </View>

        <View>
          <Section title="If Tellslip goes away" />
          <Muted>The keeper only sends transactions and never holds tokens. After its short window anyone can send the sale, and the program still checks all three promises. You can revoke every guard at any time.</Muted>
        </View>

        <Muted>There is no fee in the program.</Muted>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.m, paddingVertical: space.s },
  body: { paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.xl, gap: space.l },
  step: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
  num: { width: 28, height: 28, borderRadius: 8, backgroundColor: color.brand, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  promise: { flexDirection: 'row', gap: space.s, alignItems: 'flex-start', paddingTop: space.s },
})
