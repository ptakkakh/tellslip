// "You are out", printed as a slip: what the guard sold, what it paid, and
// what holding would be worth now. The time is measured on chain, never
// promised. The slip is the one place the receipt motif appears.
import { router, useLocalSearchParams } from 'expo-router'
import { type ReactNode, useEffect, useState } from 'react'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import Animated, { ZoomIn, useReducedMotion } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'

import { explorerTx, short, units, when } from '@/tellslip/format'
import { useRevoke } from '@/tellslip/hooks'
import { color, font, space } from '@/tellslip/theme'
import { Body, Button, ClusterBadge, Icon, Mono, Muted, Small, Strong } from '@/tellslip/ui'

/** The torn edge of the slip: a row of teeth, pointing up or down. */
function Teeth({ down = false }: { down?: boolean }) {
  const n = 24
  const d = Array.from({ length: n }, (_, i) => `L${i * 10 + 5} ${down ? 8 : 0} L${i * 10 + 10} ${down ? 0 : 8}`).join(' ')
  return (
    <Svg width="100%" height={8} viewBox={`0 0 ${n * 10} 8`} preserveAspectRatio="none">
      <Path d={`M0 ${down ? 0 : 8} ${d} Z`} fill={color.surface} />
    </Svg>
  )
}

/** A printed line: the label, a dotted leader, the value. */
const Line = ({ label, value }: { label: string; value: ReactNode }) => (
  <View style={st.line}>
    <Small style={st.lineLabel}>{label}</Small>
    <View style={st.leader} />
    {typeof value === 'string' ? <Body style={st.lineValue}>{value}</Body> : value}
  </View>
)

/** Counts up to the amount once, in under a second; at once under reduced motion. */
function useCountUp(target: number, ms = 800): number {
  const reduced = useReducedMotion()
  const [v, setV] = useState(reduced ? target : 0)
  useEffect(() => {
    if (reduced) return
    const start = Date.now()
    let raf = 0
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / ms)
      setV(target * (1 - Math.pow(1 - t, 3)))
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms, reduced])
  return v
}

export default function Receipt() {
  const p = useLocalSearchParams<{ amount: string; proceeds: string; ifHeld: string; sale: string; seconds: string; cluster: string; at?: string; symbol?: string }>()
  const devnet = p.cluster === 'devnet'
  const unit = devnet ? 'practice SOL' : 'SOL'
  const quote = (v?: string) => units(BigInt(v || '0'), 9, 4)
  const kept = BigInt(p.proceeds || '0') - BigInt(p.ifHeld || '0')
  const target = Number(BigInt(p.proceeds || '0')) / 1e9
  const shown = useCountUp(target)
  const { revoke, busy } = useRevoke()
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={st.body}>
        <View style={st.slip}>
          <Teeth />
          <View style={st.paper}>
            <View style={st.top}>
              <Small>Receipt</Small>
              <Small>{p.at ? when(Number(p.at)) : devnet ? 'Devnet' : ''}</Small>
            </View>
            <View style={st.head}>
              <Animated.View entering={ZoomIn.springify().damping(12)}>
                <Icon name="check-circle" size={40} tint={color.safe} />
              </Animated.View>
              <Strong style={st.out}>You are out</Strong>
            </View>
            <Body style={st.amount}>{shown === target ? quote(p.proceeds) : shown.toFixed(4)}</Body>
            <Small style={st.sub}>{`${unit} for ${units(BigInt(p.amount || '0'), 6, 0)} ${p.symbol || 'PRAC'}`}</Small>
            <View style={st.cut} />
            <Line label="If you had held" value={quote(p.ifHeld)} />
            <Line label="Kept" value={<Body style={[st.lineValue, { color: kept > 0n ? color.safe : color.text, fontFamily: font.bodyBold }]}>{quote(kept.toString())}</Body>} />
            {p.seconds ? <Line label="From the trigger" value={`${p.seconds} s`} /> : null}
            {p.sale ? <Line label="Sale" value={<Mono selectable>{short(p.sale)}</Mono>} /> : null}
            <View style={st.cut} />
            <Small style={st.foot}>{devnet ? 'Sold by the Tellslip program, on devnet' : 'Sold by the Tellslip program'}</Small>
          </View>
          <Teeth down />
        </View>
        <Muted>{'Your rule, carried out by a Solana program. "If you had held" is what the same amount would sell for in the pool now.'}</Muted>
        {devnet ? <ClusterBadge label="Devnet coins have no value." /> : null}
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
  body: { paddingHorizontal: space.m, paddingTop: space.l, paddingBottom: space.l, gap: space.m },
  slip: {},
  paper: { backgroundColor: color.surface, paddingHorizontal: space.m + 2, paddingVertical: space.s, gap: space.xs },
  top: { flexDirection: 'row', justifyContent: 'space-between' },
  head: { alignItems: 'center', gap: space.s, marginTop: space.m },
  out: { fontSize: 18, color: color.safe, fontFamily: font.head },
  amount: { textAlign: 'center', fontFamily: font.amount, fontSize: 44, lineHeight: 52, letterSpacing: -1.4, fontVariant: ['tabular-nums'], marginTop: space.s },
  sub: { textAlign: 'center', color: color.text2 },
  cut: { height: 1, borderWidth: 1, borderStyle: 'dashed', borderColor: color.line, borderRadius: 1, marginVertical: space.m - 4 },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingVertical: 5 },
  lineLabel: { color: color.text2 },
  leader: { flex: 1, height: 1, borderWidth: 1, borderStyle: 'dotted', borderColor: color.line, borderRadius: 1, marginBottom: 5 },
  lineValue: { fontVariant: ['tabular-nums'] },
  foot: { textAlign: 'center', fontSize: 12 },
  actions: { paddingHorizontal: space.m, gap: space.s, paddingTop: space.s },
})
