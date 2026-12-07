import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import type { ComponentProps, ReactNode } from 'react'
import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native'
import Svg, { G, Path } from 'react-native-svg'

import { color, font, radius, space } from './theme'

type T = { children: ReactNode; style?: StyleProp<TextStyle>; selectable?: boolean; numberOfLines?: number }

export const Heading = ({ children, style }: T) => <Text accessibilityRole="header" style={[s.heading, style]}>{children}</Text>
export const Title = ({ children, style, numberOfLines }: T) => <Text numberOfLines={numberOfLines} style={[s.title, style]}>{children}</Text>
export const Body = ({ children, style, numberOfLines }: T) => <Text numberOfLines={numberOfLines} style={[s.body, style]}>{children}</Text>
export const Strong = ({ children, style, numberOfLines }: T) => <Text numberOfLines={numberOfLines} style={[s.body, s.strong, style]}>{children}</Text>
export const Muted = ({ children, style, numberOfLines }: T) => <Text numberOfLines={numberOfLines} style={[s.body, s.muted, style]}>{children}</Text>
export const Small = ({ children, style, numberOfLines }: T) => <Text numberOfLines={numberOfLines} style={[s.small, style]}>{children}</Text>
export const Amount = ({ children, style }: T) => <Text style={[s.amount, style]}>{children}</Text>
/** Only for addresses, mints and transaction hashes. */
export const Mono = ({ children, style, selectable }: T) => <Text selectable={selectable} style={[s.mono, style]}>{children}</Text>

export type IconName = ComponentProps<typeof MaterialIcons>['name']
/** Material icons, only where they mean an action or a state. */
export const Icon = ({ name, size = 22, tint = color.text2 }: { name: IconName; size?: number; tint?: string }) => (
  <MaterialIcons name={name} size={size} color={tint} />
)

/** The Tellslip mark on its apricot tile. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <View style={[s.mark, { width: size, height: size, borderRadius: size * 0.28 }]}>
      <Svg width={size * 0.8} height={size * 0.8} viewBox="0 0 120 120">
        <G transform="translate(-4.750 6.340)" fill={color.inkOnBrand}>
          <Path d="M102.20 9.82 L65.14 19.75 L17.80 19.75 L17.80 31.25 L55.40 31.25 L55.40 49.10 L75.40 53.90 L75.40 28.91 L102.20 21.73 Z" />
          <Path d="M79.97 66.10 L60.15 60.60 L58.43 110.00 L78.44 110.00 Z" />
        </G>
      </Svg>
    </View>
  )
}

export function Button(p: {
  label: string
  onPress: () => void
  busy?: boolean
  disabled?: boolean
  kind?: 'main' | 'plain' | 'danger' | 'quiet'
  icon?: IconName
}) {
  const kind = p.kind ?? 'main'
  const off = p.disabled || p.busy
  const ink = kind === 'main' ? color.inkOnBrand : kind === 'danger' ? color.tripped : color.text
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!p.busy }}
      disabled={off}
      onPress={p.onPress}
      style={({ pressed }) => [s.button, kind === 'main' ? s.main : kind === 'quiet' ? s.quiet : s.plain, off && s.off, pressed && s.pressed]}
    >
      {p.busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <View style={s.buttonInner}>
          {p.icon ? <Icon name={p.icon} size={20} tint={ink} /> : null}
          <Text style={[s.buttonText, { color: ink }]}>{p.label}</Text>
        </View>
      )}
    </Pressable>
  )
}

/** A round icon button for a bar: settings, back. */
export const IconButton = ({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}>
    <Icon name={name} size={22} tint={color.text} />
  </Pressable>
)

/** A card is only for an object you act on: a bag, a guard, a receipt. */
export const Card = ({ children, style, onPress, label }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string }) =>
  onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.card, style, pressed && s.cardPressed]}>
      {children}
    </Pressable>
  ) : (
    <View style={[s.card, style]}>{children}</View>
  )

export const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <View style={s.row}>
    <Muted style={s.rowLabel}>{label}</Muted>
    <View style={s.rowValue}>{typeof value === 'string' ? <Body>{value}</Body> : value}</View>
  </View>
)

/** A group's name above it, with an optional action on the right. */
export const Section = ({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) => (
  <View style={s.section}>
    <Strong style={s.sectionTitle}>{title}</Strong>
    {action && onAction ? (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onAction}>
        <Strong style={s.sectionAction}>{action}</Strong>
      </Pressable>
    ) : null}
  </View>
)

/** A line in a list: an icon, a title and detail, and a chevron when it opens something. */
export function ListRow(p: { icon?: IconName; title: string; detail?: string; value?: ReactNode; onPress?: () => void; tint?: string }) {
  const inner = (
    <>
      {p.icon ? (
        <View style={s.listIcon}>
          <Icon name={p.icon} size={20} tint={p.tint ?? color.text2} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Body style={p.tint ? { color: p.tint } : undefined}>{p.title}</Body>
        {p.detail ? <Small>{p.detail}</Small> : null}
      </View>
      {p.value ?? null}
      {p.onPress ? <Icon name="chevron-right" size={22} tint={color.muted} /> : null}
    </>
  )
  return p.onPress ? (
    <Pressable accessibilityRole="button" onPress={p.onPress} style={({ pressed }) => [s.listRow, pressed && s.listPressed]}>
      {inner}
    </Pressable>
  ) : (
    <View style={s.listRow}>{inner}</View>
  )
}

export type Tone = 'armed' | 'tripped' | 'safe' | 'quiet'
const toneColor = (t: Tone) => (t === 'armed' ? color.armed : t === 'tripped' ? color.tripped : t === 'safe' ? color.safe : color.muted)

/** A state in words with its colour: armed, selling, out. */
export const State = ({ label, tone }: { label: string; tone: Tone }) => (
  <View style={s.state}>
    <View style={[s.dot, { backgroundColor: toneColor(tone) }]} />
    <Small style={{ color: toneColor(tone), fontFamily: font.bodyBold }}>{label}</Small>
  </View>
)

/** Which cluster this is, always on screen while it is not mainnet. */
export const ClusterBadge = ({ label }: { label: string }) => (
  <View style={s.badge}>
    <Small style={s.badgeText}>{label}</Small>
  </View>
)

/** A token's first letters on a tile, in place of a logo we do not fetch. */
export const TokenTile = ({ text }: { text: string }) => (
  <View style={s.tile}>
    <Text style={s.tileText}>{(text.length <= 3 ? text : text.slice(0, 2)).toUpperCase()}</Text>
  </View>
)

/** Real steps only (docs/design.md): where you are in a flow. */
export function Steps({ at, of }: { at: number; of: number }) {
  return (
    <View accessibilityLabel={`Step ${at} of ${of}`} style={s.steps}>
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={[s.stepBar, i < at && s.stepOn]} />
      ))}
    </View>
  )
}

/** A bar for how close something is to a line: 0 to 1. */
export const Meter = ({ value, tone }: { value: number; tone: Tone }) => (
  <View style={s.meter}>
    <View style={[s.meterFill, { width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`, backgroundColor: toneColor(tone) }]} />
  </View>
)

export const Divider = () => <View style={s.divider} />

export const s = StyleSheet.create({
  heading: { fontFamily: font.head, fontSize: 28, lineHeight: 34, color: color.text, letterSpacing: -0.28 },
  title: { fontFamily: font.head, fontSize: 20, lineHeight: 26, color: color.text, letterSpacing: -0.2 },
  body: { fontFamily: font.body, fontSize: 16, lineHeight: 23, color: color.text },
  strong: { fontFamily: font.bodyBold },
  muted: { color: color.text2 },
  small: { fontFamily: font.body, fontSize: 14, lineHeight: 20, color: color.muted },
  amount: { fontFamily: font.amount, fontSize: 34, lineHeight: 40, color: color.text, fontVariant: ['tabular-nums'] },
  mono: { fontFamily: font.mono, fontSize: 14, color: color.text2 },
  mark: { backgroundColor: color.brand, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 52, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  buttonInner: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  main: { backgroundColor: color.brand },
  plain: { backgroundColor: 'transparent' },
  quiet: { backgroundColor: color.raised },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  buttonText: { fontFamily: font.bodyBold, fontSize: 17 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface },
  card: { backgroundColor: color.surface, borderRadius: radius.l, padding: space.m, gap: space.s },
  cardPressed: { backgroundColor: color.raised },
  row: { flexDirection: 'row', gap: space.m, paddingVertical: space.s },
  rowLabel: { width: 112 },
  rowValue: { flex: 1 },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: space.s },
  sectionTitle: { color: color.text2 },
  sectionAction: { color: color.brand },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m - 2, minHeight: 56 },
  listPressed: { opacity: 0.7 },
  listIcon: { width: 36, height: 36, borderRadius: radius.s, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
  state: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badge: { alignSelf: 'flex-start', borderRadius: radius.s, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.s, paddingVertical: 2 },
  badgeText: { color: color.text2 },
  tile: { width: 44, height: 44, borderRadius: radius.m, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontFamily: font.head, fontSize: 16, color: color.text2 },
  steps: { flexDirection: 'row', gap: 6 },
  stepBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: color.line },
  stepOn: { backgroundColor: color.brand },
  meter: { height: 6, borderRadius: 3, backgroundColor: color.line, overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
})
