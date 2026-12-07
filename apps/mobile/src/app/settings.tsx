// The wallet, the cluster, notifications and where Tellslip comes from. No
// setting changes what a guard does: a guard has none.
import { useQuery } from '@tanstack/react-query'
import { TELLSLIP_PROGRAM_ADDRESS } from '@tellslip/sdk'
import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { explorerAddress, short } from '@/tellslip/format'
import { CLUSTER, useOwner } from '@/tellslip/hooks'
import { color, space } from '@/tellslip/theme'
import { Divider, IconButton, ListRow, Mono, Section, Small, Title } from '@/tellslip/ui'

const REPO = 'https://github.com/ptakkakh/tellslip'

export default function Settings() {
  const { wallet, connected, practiceKey } = useOwner()
  const allowed = useQuery({ queryKey: ['notifications'], queryFn: async () => (await Notifications.getPermissionsAsync()).granted })

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.bar}>
        <IconButton name="arrow-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Title>Settings</Title>
      </View>
      <ScrollView contentContainerStyle={st.body}>
        <View>
          <Section title="Wallet" />
          {connected ? (
            <>
              <ListRow icon="account-balance-wallet" title={short(connected)} detail="Connected. Your wallet signs every guard." />
              <Divider />
              <ListRow icon="logout" title="Disconnect" onPress={() => void wallet.disconnect().catch(() => {})} />
            </>
          ) : (
            <ListRow icon="account-balance-wallet" title="Connect wallet" detail="Phantom, Solflare or Seed Vault" onPress={() => void wallet.connect().catch(() => {})} />
          )}
          <Divider />
          <ListRow icon="key" title="Practice key on this phone" detail={practiceKey ? `${short(practiceKey)}, signs practice guards when no wallet is connected` : 'Made on first practice'} />
        </View>

        <View>
          <Section title="Network" />
          <ListRow icon="lan" title="Devnet" detail="The beta runs on devnet. Mainnet comes later, with its own limits." />
        </View>

        <View>
          <Section title="Notifications" />
          <ListRow
            icon={allowed.data ? 'notifications-active' : 'notifications-off'}
            title={allowed.data ? 'Allowed' : 'Off'}
            detail="Armed, selling and the receipt, on the lock screen too. No address is shown."
            onPress={() => void Linking.openSettings()}
          />
        </View>

        <View>
          <Section title="The program" />
          <ListRow
            icon="verified"
            title="Tellslip program"
            detail="Verifiable build, the same binary on every cluster"
            onPress={() => void Linking.openURL(explorerAddress(TELLSLIP_PROGRAM_ADDRESS, CLUSTER))}
          />
          <Mono selectable style={st.program}>{TELLSLIP_PROGRAM_ADDRESS}</Mono>
        </View>

        <View>
          <Section title="About" />
          <ListRow icon="help-outline" title="How Tellslip works" onPress={() => router.push('/how')} />
          <Divider />
          <ListRow icon="code" title="Source code" detail="MIT licence, on GitHub" onPress={() => void Linking.openURL(REPO)} />
          <Divider />
          <ListRow icon="bug-report" title="Report a problem" onPress={() => void Linking.openURL(`${REPO}/issues/new/choose`)} />
        </View>

        <Small style={st.version}>{`Tellslip ${Constants.expoConfig?.version ?? ''}. Not investment advice.`}</Small>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.m, paddingVertical: space.s },
  body: { paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.xl, gap: space.l },
  program: { fontSize: 11, paddingLeft: 52 },
  version: { textAlign: 'center' },
})
