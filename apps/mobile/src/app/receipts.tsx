// Every slip this phone has shown, newest first, as a small stack of paper.
// Each opens in full.
import { router } from 'expo-router'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { units, when } from '@/tellslip/format'
import { Teeth } from '@/tellslip/slip'
import { receipts } from '@/tellslip/storage'
import { color, font, space } from '@/tellslip/theme'
import { Body, Display, Enter, Press, TopBar } from '@/tellslip/ui'

// A slip in a pile never sits quite straight.
const TILT = ['-1.2deg', '0.8deg', '-0.4deg', '1.1deg']

export default function Receipts() {
  const history = receipts()
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <TopBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <ScrollView contentContainerStyle={st.body}>
        <Display>Slips</Display>
        {history.length ? (
          <View style={st.pile}>
            {history.map((r, i) => (
              <Enter key={`${r.at}-${r.sale}`} index={i}>
                <Press
                  label={`Slip for ${r.symbol ?? 'PRAC'}, ${when(r.at)}`}
                  onPress={() => router.push({ pathname: '/receipt', params: { ...r, at: String(r.at) } })}
                  style={[st.slip, { transform: [{ rotate: TILT[i % TILT.length] }] }]}
                >
                  <View style={st.paper}>
                    <View style={st.row}>
                      <Text style={st.amount}>{units(BigInt(r.proceeds), 9, 4)}</Text>
                      <Text style={st.stamp}>SOLD</Text>
                    </View>
                    <Text style={st.detail}>{`${r.cluster === 'devnet' ? 'practice SOL' : 'SOL'} for ${units(BigInt(r.amount), 6, 0)} ${r.symbol ?? 'PRAC'}`}</Text>
                    <Text style={st.date}>{when(r.at)}</Text>
                  </View>
                  <Teeth down />
                </Press>
              </Enter>
            ))}
          </View>
        ) : (
          <Body style={st.empty}>When a guard sells, its slip stays here: what it sold, what it paid, and what holding would give.</Body>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.l - 4, paddingTop: space.s, paddingBottom: space.xl, gap: space.l },
  pile: { gap: space.m },
  slip: { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  paper: { backgroundColor: color.paper, borderTopLeftRadius: 4, borderTopRightRadius: 4, paddingHorizontal: space.m + 2, paddingTop: space.m, paddingBottom: space.s, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  amount: { fontFamily: font.amount, fontSize: 26, lineHeight: 32, color: color.ink, fontVariant: ['tabular-nums'] },
  stamp: { fontFamily: font.head, fontSize: 12, letterSpacing: 1, color: color.stamp, borderWidth: 2, borderColor: color.stamp, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 1, transform: [{ rotate: '-6deg' }] },
  detail: { fontFamily: font.bodyMedium, fontSize: 14, color: color.ink2 },
  date: { fontFamily: font.body, fontSize: 13, color: color.ink2, marginTop: space.xs },
  empty: { color: color.text2 },
})
