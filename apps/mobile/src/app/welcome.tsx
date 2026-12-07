// The first start: the promise on the orange block, what a guard does in
// three steps on the sheet, the trust sentence, and the ways in. Shown once.
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useFocusEffect } from 'expo-router'
import { setStatusBarStyle } from 'expo-status-bar'
import { useCallback } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

import { TRUST } from '@/tellslip/format'
import { setWelcomed } from '@/tellslip/storage'
import { color, font, space } from '@/tellslip/theme'
import { Block, BlockText, Body, Button, ClusterBadge, Muted, Numbered, Sheet, Wordmark } from '@/tellslip/ui'

const STEPS = [
  { title: 'Arm a guard', text: 'Choose how much of a token to protect. Your wallet approves only that amount.' },
  { title: 'We watch the insiders', text: 'The creator, the first buyers and the large early holders, read from chain.' },
  { title: 'You are out first', text: 'When they start dumping, a Solana program sells what you armed and pays you.' },
]

export default function Welcome() {
  const wallet = useMobileWallet()
  const insets = useSafeAreaInsets()
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('dark')
      return () => setStatusBarStyle('light')
    }, []),
  )
  const go = (to: '/' | '/practice') => {
    setWelcomed()
    router.replace('/')
    if (to === '/practice') router.push('/practice')
  }
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView style={st.scroll} contentContainerStyle={{ flexGrow: 1 }}>
        <Block
          bar={
            <>
              <Wordmark />
              <ClusterBadge label="Devnet" ink={color.inkOnBrand} />
            </>
          }
        >
          <BlockText
            title="Sell before the insiders finish selling"
            lead="A guard on your bag watches the wallets that can crash it, and gets you out when they start dumping."
          />
        </Block>
        <Sheet bottom={insets.bottom}>
          <Numbered items={STEPS} />
          <Body style={st.trust}>{TRUST}</Body>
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
        </Sheet>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.brand },
  scroll: { backgroundColor: color.brand },
  trust: { fontFamily: font.bodyBold },
  foot: { gap: space.xs, marginTop: 'auto' },
  note: { textAlign: 'center', fontSize: 13, paddingTop: space.xs },
})
