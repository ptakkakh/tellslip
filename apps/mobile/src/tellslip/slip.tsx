// The slip: the one thing in the app made to look like paper, with a torn
// edge, printed lines and a stamp. It can print: it feeds out of a slot in
// nine steps with a light tap for each, then the stamp lands with a firmer one.
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'

import { haptic } from './notify'
import { color, font, motion, radius, space } from './theme'

/** The torn edge of the slip: a row of teeth, pointing up or down. */
export function Teeth({ down = false, fill = color.paper }: { down?: boolean; fill?: string }) {
  const n = 24
  const d = Array.from({ length: n }, (_, i) => `L${i * 10 + 5} ${down ? 8 : 0} L${i * 10 + 10} ${down ? 0 : 8}`).join(' ')
  return (
    <Svg width="100%" height={8} viewBox={`0 0 ${n * 10} 8`} preserveAspectRatio="none">
      <Path d={`M0 ${down ? 0 : 8} ${d} Z`} fill={fill} />
    </Svg>
  )
}

/** A printed line on paper: the label, a dotted leader, the value. */
export const SlipLine = ({ label, value, tint }: { label: string; value: ReactNode; tint?: string }) => (
  <View style={st.line}>
    <Text style={st.lineLabel}>{label}</Text>
    <View style={st.leader} />
    {typeof value === 'string' ? <Text style={[st.lineValue, tint ? { color: tint, fontFamily: font.bodyHeavy } : null]}>{value}</Text> : value}
  </View>
)

/** A dashed cut across the paper. */
export const Cut = () => <View style={st.cut} />

/** Ink on the slip: a small label and a big amount. */
export const PaperSmall = ({ children, style }: { children: ReactNode; style?: StyleProp<object> }) => <Text style={[st.small, style]}>{children}</Text>
export const PaperAmount = ({ children }: { children: ReactNode }) => <Text style={st.amount}>{children}</Text>

/** The stamp: a green box of words set at an angle, the way a clerk would. */
export function Stamp({ text, show = true }: { text: string; show?: boolean }) {
  const reduced = useReducedMotion()
  const v = useSharedValue(show ? 1 : 0)
  useEffect(() => {
    v.set(show ? (reduced ? 1 : withTiming(1, { duration: motion.base, easing: Easing.out(Easing.back(2)) })) : 0)
  }, [show, reduced, v])
  const anim = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ rotate: '-7deg' }, { scale: 1.5 - 0.5 * v.value }] }))
  return (
    <Animated.View accessibilityLabel={text} style={[st.stamp, anim]}>
      <Text style={st.stampText}>{text}</Text>
    </Animated.View>
  )
}

/**
 * The paper with its torn edges. With `print`, it feeds out from under a dark
 * slot in nine steps over 1.7 s, one light tap a step; `onPrinted` runs when
 * the last line is out, which is when a stamp should land.
 */
export function Slip({ children, print = false, onPrinted, style }: { children: ReactNode; print?: boolean; onPrinted?: () => void; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion()
  const animate = print && !reduced
  const [h, setH] = useState(0)
  const p = useSharedValue(animate ? 0 : 1)
  const done = useRef(onPrinted)
  useEffect(() => {
    done.current = onPrinted
  })
  useEffect(() => {
    if (!print) return
    if (!animate) {
      done.current?.()
      return
    }
    if (!h) return
    p.set(withDelay(motion.base, withTiming(1, { duration: motion.print, easing: Easing.steps(9, true) })))
    const timers: ReturnType<typeof setTimeout>[] = []
    for (let i = 1; i <= 9; i++) timers.push(setTimeout(() => void haptic.line(), motion.base + (motion.print / 9) * (i - 1)))
    timers.push(
      setTimeout(() => {
        void haptic.stamp()
        done.current?.()
      }, motion.base + motion.print + 60),
    )
    return () => timers.forEach(clearTimeout)
  }, [print, animate, h, p])
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: -(1 - p.value) * h }] }))
  return (
    <View style={style}>
      {print ? <View style={st.slot} /> : null}
      <View style={[st.clip, print && st.clipUnderSlot]}>
        <Animated.View onLayout={(e) => setH(e.nativeEvent.layout.height)} style={[st.shadow, anim]}>
          <Teeth />
          <View style={st.paper}>{children}</View>
          <Teeth down />
        </Animated.View>
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  slot: { height: 10, borderRadius: 5, backgroundColor: '#0E0905', marginHorizontal: -space.s, zIndex: 1 },
  clip: { overflow: 'hidden', paddingBottom: space.m },
  clipUnderSlot: { marginTop: -5, paddingHorizontal: 2 },
  shadow: { shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  paper: { backgroundColor: color.paper, paddingHorizontal: space.m + 4, paddingVertical: space.s + 2, gap: space.xs },
  small: { fontFamily: font.bodyMedium, fontSize: 13, lineHeight: 18, color: color.ink2 },
  amount: { fontFamily: font.amount, fontSize: 40, lineHeight: 46, color: color.ink, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingVertical: 5 },
  lineLabel: { fontFamily: font.body, fontSize: 14, color: color.ink2 },
  leader: { flex: 1, height: 1, borderWidth: 1, borderStyle: 'dotted', borderColor: '#CDBFA9', borderRadius: 1, marginBottom: 5 },
  lineValue: { fontFamily: font.bodyBold, fontSize: 15, color: color.ink, fontVariant: ['tabular-nums'] },
  cut: { height: 1, borderWidth: 1, borderStyle: 'dashed', borderColor: '#CDBFA9', borderRadius: 1, marginVertical: space.s + 2 },
  stamp: { alignSelf: 'flex-start', borderWidth: 2.5, borderColor: color.stamp, borderRadius: radius.s, paddingHorizontal: space.s + 2, paddingVertical: 3 },
  stampText: { fontFamily: font.head, fontSize: 15, letterSpacing: 1, color: color.stamp },
})
