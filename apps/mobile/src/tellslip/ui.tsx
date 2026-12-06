import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native'

import { color, font, space } from './theme'

type T = { children: ReactNode; style?: StyleProp<TextStyle>; selectable?: boolean }

export const Heading = ({ children, style }: T) => <Text accessibilityRole="header" style={[s.heading, style]}>{children}</Text>
export const Body = ({ children, style }: T) => <Text style={[s.body, style]}>{children}</Text>
export const Muted = ({ children, style }: T) => <Text style={[s.body, s.muted, style]}>{children}</Text>
export const Amount = ({ children, style }: T) => <Text style={[s.amount, style]}>{children}</Text>
/** Only for addresses, mints and transaction hashes. */
export const Mono = ({ children, style, selectable }: T) => <Text selectable={selectable} style={[s.mono, style]}>{children}</Text>

export function Button(p: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; kind?: 'main' | 'plain' | 'danger' }) {
  const kind = p.kind ?? 'main'
  const off = p.disabled || p.busy
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!p.busy }}
      disabled={off}
      onPress={p.onPress}
      style={({ pressed }) => [s.button, kind === 'main' ? s.main : s.plain, off && s.off, pressed && s.pressed]}
    >
      {p.busy ? (
        <ActivityIndicator color={kind === 'main' ? color.inkOnBrand : color.text} />
      ) : (
        <Text style={[s.buttonText, kind === 'main' ? s.mainText : kind === 'danger' ? s.dangerText : s.plainText]}>{p.label}</Text>
      )}
    </Pressable>
  )
}

/** A card is only for an object you act on: a bag, a receipt. */
export const Card = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.card, style]}>{children}</View>

export const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <View style={s.row}>
    <Muted style={s.rowLabel}>{label}</Muted>
    <View style={s.rowValue}>{typeof value === 'string' ? <Body>{value}</Body> : value}</View>
  </View>
)

export const s = StyleSheet.create({
  heading: { fontFamily: font.head, fontSize: 28, lineHeight: 34, color: color.text, letterSpacing: -0.28 },
  body: { fontFamily: font.body, fontSize: 16, lineHeight: 23, color: color.text },
  muted: { color: color.text2 },
  amount: { fontFamily: font.amount, fontSize: 34, lineHeight: 40, color: color.text, fontVariant: ['tabular-nums'] },
  mono: { fontFamily: font.mono, fontSize: 14, color: color.text2 },
  button: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  main: { backgroundColor: color.brand },
  plain: { backgroundColor: 'transparent' },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  buttonText: { fontFamily: font.bodyBold, fontSize: 17 },
  mainText: { color: color.inkOnBrand },
  plainText: { color: color.text },
  dangerText: { color: color.tripped },
  card: { backgroundColor: color.surface, borderRadius: 18, padding: space.m, gap: space.s },
  row: { flexDirection: 'row', gap: space.m, paddingVertical: space.s },
  rowLabel: { width: 112 },
  rowValue: { flex: 1 },
})
