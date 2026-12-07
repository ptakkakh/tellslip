// The first start: what a guard does in three steps, the trust sentence, and
// two ways in. Shown once.
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { TRUST } from '@/tellslip/format'
import { setWelcomed } from '@/tellslip/storage'
import { color, font, space } from '@/tellslip/theme'
import { Body, Button, Heading, Mark, Muted, Strong, Title } from '@/tellslip/ui'

const STEPS = [
  { n: '1', title: 'Arm a guard', text: 'Choose how much of a token to protect. Your wallet approves only that amount.' },
  { n: '2', title: 'We watch the insiders', text: 'The creator, the first buyers and the large early holders, read from chain.' },
  { n: '3', title: 'You are out first', text: 'When they start dumping, a Solana program sells what you armed and pays you.' },
]

export default function Welcome() {
  const wallet = useMobileWallet()
  const go = (to: '/' | '/practice') => {
    setWelcomed()
    router.replace('/')
    if (to === '/practice') router.push('/practice')
  }
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={st.body}>
        <View style={st.brand}>
          <Mark size={44} />
          <Title>Tellslip</Title>
        </View>
        <Heading>Sell before the insiders finish selling</Heading>
        <Body style={st.lead}>A guard on your bag watches the wallets that can crash it, and gets you out when they start dumping.</Body>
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
        <Body style={st.trust}>{TRUST}</Body>
      </ScrollView>
      <View style={st.foot}>
        <Button label="Try a practice guard" onPress={() => go('/practice')} />
        <Button
          label="Connect wallet"
          kind="quiet"
          icon="account-balance-wallet"
          onPress={() =>
            void wallet
              .connect()
              .then(() => go('/'))
              .catch(() => {})
          }
        />
        <Button label="Look around first" kind="plain" onPress={() => go('/')} />
        <Muted style={st.note}>Devnet beta. Practice needs no wallet and no money.</Muted>
      </View>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.m, paddingTop: space.xl, paddingBottom: space.l, gap: space.l },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.s + 2 },
  lead: { color: color.text2 },
  step: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
  num: { width: 28, height: 28, borderRadius: 8, backgroundColor: color.brand, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  trust: { fontFamily: font.bodyBold },
  foot: { paddingHorizontal: space.m, paddingBottom: space.s, gap: space.xs },
  note: { textAlign: 'center', fontSize: 13, paddingTop: space.xs },
})
