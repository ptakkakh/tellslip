// Every receipt this phone has shown, newest first. Each opens in full.
import { router } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { units, when } from '@/tellslip/format'
import { receipts } from '@/tellslip/storage'
import { color, space } from '@/tellslip/theme'
import { Divider, Enter, IconButton, ListRow, Muted, Title } from '@/tellslip/ui'

export default function Receipts() {
  const history = receipts()
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.bar}>
        <IconButton name="arrow-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Title>Receipts</Title>
      </View>
      <ScrollView contentContainerStyle={st.body}>
        {history.length ? (
          history.map((r, i) => (
            <Enter key={`${r.at}-${r.sale}`} index={i}>
              {i > 0 ? <Divider /> : null}
              <ListRow
                icon="receipt-long"
                tint={color.safe}
                title={`${units(BigInt(r.proceeds), 9, 4)} ${r.cluster === 'devnet' ? 'practice SOL' : 'SOL'}`}
                detail={`For ${units(BigInt(r.amount), 6, 0)} ${r.symbol ?? 'PRAC'}, ${when(r.at)}`}
                onPress={() => router.push({ pathname: '/receipt', params: { ...r, at: String(r.at) } })}
              />
            </Enter>
          ))
        ) : (
          <Muted>When a guard sells, its receipt stays here: what it sold, what it paid, and what holding would give.</Muted>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.m, paddingVertical: space.s },
  body: { paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.xl },
})
