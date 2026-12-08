import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { type ComponentProps, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native'
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOutUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg'

import { Glyph, Wordmark } from './brand'
import { dismissNotice, notices, subscribeNotices } from './notice'
import { color, font, motion, radius, space } from './theme'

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

/** The Tellslip mark: on its apricot tile, or bare in ink. */
export function Mark({ size = 32, bare = false, ink = color.inkOnBrand }: { size?: number; bare?: boolean; ink?: string }) {
  if (bare) return <Glyph size={size} color={ink} />
  return (
    <View style={[s.mark, { width: size, height: size, borderRadius: size * 0.27 }]}>
      <Glyph size={size * 0.8} color={ink} />
    </View>
  )
}

/** A screen's big words: Archivo, for a title that stands on its own. */
export const Display = ({ children, style }: T) => (
  <Text accessibilityRole="header" style={[s.display, style]}>
    {children}
  </Text>
)

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/**
 * A pressable that gives a little under the finger: down to 97% on press,
 * then straight back, without a bounce. Still under reduced motion.
 */
export function Press(p: {
  children: ReactNode
  onPress?: () => void
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  pressedStyle?: StyleProp<ViewStyle>
  label?: string
  role?: 'button' | 'link'
  busy?: boolean
  hitSlop?: number
}) {
  const reduced = useReducedMotion()
  const [pressed, setPressed] = useState(false)
  const scale = useSharedValue(1)
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return (
    <AnimatedPressable
      accessibilityRole={p.role ?? 'button'}
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: !!p.disabled, busy: !!p.busy }}
      disabled={p.disabled}
      hitSlop={p.hitSlop}
      onPress={p.onPress}
      onPressIn={() => {
        setPressed(true)
        if (!reduced) scale.set(withTiming(0.97, { duration: 90 }))
      }}
      onPressOut={() => {
        setPressed(false)
        scale.set(withTiming(1, { duration: 120 }))
      }}
      style={[p.style, pressed && p.pressedStyle, anim]}
    >
      {p.children}
    </AnimatedPressable>
  )
}

export function Button(p: {
  label: string
  onPress: () => void
  busy?: boolean
  disabled?: boolean
  kind?: 'main' | 'plain' | 'danger' | 'quiet' | 'dangerText'
  icon?: IconName
}) {
  const kind = p.kind ?? 'main'
  const off = p.disabled || p.busy
  const ink = kind === 'main' ? color.inkOnBrand : kind === 'danger' || kind === 'dangerText' ? color.tripped : color.text
  return (
    <Press
      busy={p.busy}
      disabled={off}
      onPress={p.onPress}
      style={[s.button, kind === 'main' ? s.main : kind === 'quiet' ? s.quiet : kind === 'danger' ? s.danger : s.plain, kind === 'dangerText' && s.short, off && s.off]}
      pressedStyle={kind === 'main' ? s.mainPressed : s.otherPressed}
    >
      {p.busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <View style={s.buttonInner}>
          {p.icon ? <Icon name={p.icon} size={19} tint={ink} /> : null}
          <Text style={[s.buttonText, { color: ink }]}>{p.label}</Text>
        </View>
      )}
    </Press>
  )
}

/** A square icon button for a bar: settings, back. `outlined` draws its edge in the ink colour. */
export const IconButton = ({ name, label, onPress, tint = color.text }: { name: IconName; label: string; onPress: () => void; tint?: string }) => (
  <Press label={label} hitSlop={8} onPress={onPress} style={s.iconButton} pressedStyle={s.otherPressed}>
    <Icon name={name} size={22} tint={tint} />
  </Press>
)

/** A card is only for an object you act on: a guard, a receipt. */
export const Card = ({ children, style, onPress, label }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string }) =>
  onPress ? (
    <Press label={label} onPress={onPress} style={[s.card, style]} pressedStyle={s.cardPressed}>
      {children}
    </Press>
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
    <Small style={s.sectionTitle}>{title}</Small>
    {action && onAction ? (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onAction}>
        <Small style={s.sectionAction}>{action}</Small>
      </Pressable>
    ) : null}
  </View>
)

/** A line in a list: an icon in the same column as a token's, a title and detail, a chevron when it opens something. */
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
    <Press onPress={p.onPress} style={s.listRow} pressedStyle={s.listPressed}>
      {inner}
    </Press>
  ) : (
    <View style={s.listRow}>{inner}</View>
  )
}

export type Tone = 'armed' | 'tripped' | 'safe' | 'quiet'
export const toneColor = (t: Tone) => (t === 'armed' ? color.armed : t === 'tripped' ? color.tripped : t === 'safe' ? color.safe : color.muted)

/** A state in words, in its colour: armed, selling, out. */
export const State = ({ label, tone }: { label: string; tone: Tone }) => (
  <Small style={{ color: toneColor(tone), fontFamily: font.bodyBold }}>{label}</Small>
)

/** Which cluster this is, always on screen while it is not mainnet. */
export const ClusterBadge = ({ label, ink = color.text2 }: { label: string; ink?: string }) => (
  <Small style={[s.badgeText, { color: ink }]}>{label}</Small>
)

/** The practice coin's own icon: a target, because it exists to be practised on. */
const PracticeCoin = ({ size }: { size: number }) => (
  <Svg width={size} height={size} viewBox="0 0 36 36">
    <Circle cx={18} cy={18} r={18} fill={color.raised} />
    <Circle cx={18} cy={18} r={11.5} fill="none" stroke={color.text} strokeWidth={2} />
    <Circle cx={18} cy={18} r={6.5} fill="none" stroke={color.text} strokeWidth={2} opacity={0.55} />
    <Circle cx={18} cy={18} r={3} fill={color.brand} />
  </Svg>
)

/** Practice SOL: SOL's three bars in sand on a brown disc, not SOL's own colours, since it is not SOL. */
const SolCoin = ({ size }: { size: number }) => (
  <Svg width={size} height={size} viewBox="0 0 36 36">
    <Circle cx={18} cy={18} r={18} fill="#4A3828" />
    <Path d="M12.5 11 H25.5 L23.1 13.6 H10.1 Z M10.1 16.7 H23.1 L25.5 19.3 H12.5 Z M12.5 22.4 H25.5 L23.1 25 H10.1 Z" fill="#F2DDB4" />
  </Svg>
)

/** The devnet market's coins, each with a mark of its own instead of a letter. */
const FERN_LEAVES = [
  [17.65, 25, 8],
  [18.24, 20.5, 7],
  [18.82, 16, 5.5],
  [19.34, 12, 4],
] as const
const leaf = (x: number, y: number, w: number, side: 1 | -1) =>
  `M${x} ${y} Q${x + side * w * 0.6} ${y - 0.5} ${x + side * w} ${y - 3.5} Q${x + side * w * 0.45} ${y - 2.8} ${x} ${y - 1.4} Z`

const MARKET_LOGOS: Record<string, ReactNode> = {
  FERN: (
    <>
      <Circle cx={18} cy={18} r={18} fill="#1E4D2B" />
      <Path d="M17 30 C18 22 19 15 20 7" stroke="#8FE3A1" strokeWidth={1.4} strokeLinecap="round" fill="none" />
      {FERN_LEAVES.map(([x, y, w]) => (
        <G key={y} fill="#8FE3A1">
          <Path d={leaf(x, y, w, -1)} />
          <Path d={leaf(x, y, w, 1)} />
        </G>
      ))}
    </>
  ),
  KILN: (
    <>
      <Circle cx={18} cy={18} r={18} fill="#5A2618" />
      <Rect x={16.5} y={6} width={3} height={4.5} rx={0.6} fill="#E8A07A" />
      <Path d="M9 27 V18 A9 9 0 0 1 27 18 V27 Z" fill="#C2603A" />
      <Path d="M13.5 27 V21.5 A4.5 4.5 0 0 1 22.5 21.5 V27 Z" fill="#2A120B" />
      <Path d="M18 26.5 C15.6 25.6 15.8 23 17.4 21.2 C17.4 22.6 18.4 23 18.8 22.2 C19.4 21 18.8 19.8 18.4 19.2 C21 20.4 21.4 23.4 20.6 24.8 C20 26 19 26.5 18 26.5 Z" fill="#FFC53D" />
      <Rect x={7} y={27} width={22} height={2} rx={1} fill="#E8A07A" />
    </>
  ),
  MOTH: (
    <>
      <Circle cx={18} cy={18} r={18} fill="#2E2A4F" />
      <G fill="#E9D8A6">
        <Path d="M18 14 C14 8 7 8 7.5 13.5 C8 17.5 13 18.5 18 17 Z" />
        <Path d="M18 14 C22 8 29 8 28.5 13.5 C28 17.5 23 18.5 18 17 Z" />
        <Path d="M18 17.5 C14 18 10 21 11.5 24.5 C13 27 16.5 24 18 20.5 Z" />
        <Path d="M18 17.5 C22 18 26 21 24.5 24.5 C23 27 19.5 24 18 20.5 Z" />
      </G>
      <Circle cx={12} cy={13} r={1.6} fill="#2E2A4F" />
      <Circle cx={24} cy={13} r={1.6} fill="#2E2A4F" />
      <Ellipse cx={18} cy={18} rx={1.4} ry={6.5} fill="#B79E6A" />
      <Path d="M17.4 12 C16.5 9.5 15 8 13.5 7.5 M18.6 12 C19.5 9.5 21 8 22.5 7.5" stroke="#E9D8A6" strokeWidth={0.9} strokeLinecap="round" fill="none" />
    </>
  ),
}

/** A colour per mint, so unknown tokens are told apart before their logo loads. */
const hue = (key: string) => [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

/**
 * A token's icon: its logo when we have one, the practice coins' own marks,
 * the devnet market's marks for its coins (`market`: the mint came from the
 * market list, so another token of the same name never gets one), else its
 * first letter on a disc coloured by its mint.
 */
export function TokenIcon({ kind, symbol, mint, size = 38, market = false }: { kind: 'practice' | 'sol' | 'other'; symbol: string; mint: string; size?: number; market?: boolean }) {
  if (kind === 'practice') return <PracticeCoin size={size} />
  if (kind === 'sol') return <SolCoin size={size} />
  const logo = market ? MARKET_LOGOS[symbol] : undefined
  if (logo)
    return (
      <Svg width={size} height={size} viewBox="0 0 36 36" accessibilityLabel={symbol}>
        {logo}
      </Svg>
    )
  return (
    <View style={[s.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: `hsl(${hue(mint)}, 35%, 28%)` }]}>
      <Text style={s.discText}>{symbol.slice(0, 1).toUpperCase()}</Text>
    </View>
  )
}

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

/** Numbered steps: an orange 01, 02, 03 beside each, a rule between them. */
export function Numbered({ items }: { items: { title?: string; text: string }[] }) {
  return (
    <View>
      {items.map((it, i) => (
        <View key={it.text} style={[s.numbered, i > 0 && s.numberedRule]}>
          <Text style={s.numeral}>{String(i + 1).padStart(2, '0')}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            {it.title ? <Strong>{it.title}</Strong> : null}
            {it.title ? <Muted>{it.text}</Muted> : <Body>{it.text}</Body>}
          </View>
        </View>
      ))}
    </View>
  )
}

/** A bar for how close something is to a line: 0 to 1. */
export function Meter({ value, tone }: { value: number; tone: Tone }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100)
  const w = useSharedValue(0)
  useEffect(() => {
    w.set(withTiming(pct, { duration: 420 }))
  }, [pct, w])
  const anim = useAnimatedStyle(() => ({ width: `${w.value}%` }))
  return (
    <View style={s.meter}>
      <Animated.View style={[s.meterFill, { backgroundColor: toneColor(tone) }, anim]} />
    </View>
  )
}

/** A grey shape that breathes where content is still loading. */
export function Skeleton({ width, height = 12, round = false }: { width: number | `${number}%`; height?: number; round?: boolean }) {
  const reduced = useReducedMotion()
  const o = useSharedValue(0.5)
  useEffect(() => {
    if (!reduced) o.set(withRepeat(withTiming(1, { duration: 700 }), -1, true))
  }, [o, reduced])
  const anim = useAnimatedStyle(() => ({ opacity: o.value }))
  return <Animated.View style={[s.skeleton, { width, height, borderRadius: round ? height / 2 : 6 }, anim]} />
}

/** A list row while its data loads: a tile and two lines. */
export const SkeletonRow = () => (
  <View style={s.tokenRow}>
    <Skeleton width={36} height={36} />
    <View style={{ flex: 1, gap: 6 }}>
      <Skeleton width="55%" />
      <Skeleton width="35%" height={10} />
    </View>
  </View>
)

/** Rows come in from just below, one after another; nothing under reduced motion. */
export const Enter = ({ children, index = 0 }: { children: ReactNode; index?: number }) => (
  <Animated.View entering={FadeInDown.duration(260).delay(Math.min(index, 8) * 45)}>{children}</Animated.View>
)

export type Action = { icon: IconName; label: string; onPress: () => void; tint?: string }

/** The main actions under the header: a tile each, its name under it. */
export function ActionBar({ actions }: { actions: Action[] }) {
  return (
    <View style={s.actionBar}>
      {actions.map((a) => (
        <Press key={a.label} label={a.label} onPress={a.onPress} style={s.action} pressedStyle={s.actionPressed}>
          <View style={s.actionTile}>
            <Icon name={a.icon} size={22} tint={a.tint ?? color.text} />
          </View>
          <Small style={s.actionText}>{a.label}</Small>
        </Press>
      ))}
    </View>
  )
}

export const Divider = () => <View style={s.divider} />

/** The home screen's top: the mark on its tile, the wordmark, the cluster while it is not mainnet, one action. */
export function AppHeader({ cluster, trailing }: { cluster?: string; trailing?: ReactNode }) {
  return (
    <View style={s.appHeader}>
      <Mark size={30} />
      <Wordmark height={16} color={color.text} />
      <View style={{ flex: 1 }} />
      {cluster ? <Small style={s.cluster}>{cluster}</Small> : null}
      {trailing}
    </View>
  )
}

/** An inner screen's top: back (or close), what it is, one action at the right. */
export function TopBar({ onBack, icon = 'arrow-back', label = 'Back', title, trailing }: { onBack: () => void; icon?: IconName; label?: string; title?: string; trailing?: ReactNode }) {
  return (
    <View style={s.topBar}>
      <IconButton name={icon} label={label} onPress={onBack} />
      <Small style={s.topTitle} numberOfLines={1}>
        {title ?? ''}
      </Small>
      {trailing ?? <View style={{ width: 40 }} />}
    </View>
  )
}

/** One big number in Archivo with its unit, and a sentence under it. */
export function Hero({ amount, unit, line }: { amount: string; unit?: string; line?: string }) {
  return (
    <View>
      <View style={s.amountLine}>
        <Text style={s.heroAmount} numberOfLines={1} adjustsFontSizeToFit>
          {amount}
        </Text>
        {unit ? <Text style={s.heroUnit}>{unit}</Text> : null}
      </View>
      {line ? (
        <Text accessibilityLiveRegion="polite" style={s.heroLine}>
          {line}
        </Text>
      ) : null}
    </View>
  )
}

/** A thick bar for how much of something has passed, its state on the left and what is left on the right. */
export function TimeBar({ fill, tone, left, right }: { fill: number; tone: Tone; left: string; right?: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, fill)) * 1000) / 10
  const w = useSharedValue(pct)
  useEffect(() => {
    w.set(withTiming(pct, { duration: motion.bar }))
  }, [pct, w])
  const anim = useAnimatedStyle(() => ({ width: `${w.value}%` }))
  return (
    <View accessibilityLabel={right ? `${left}, ${right}` : left}>
      <View style={s.timeTrack}>
        <Animated.View style={[s.timeFill, { backgroundColor: toneColor(tone) }, anim]} />
      </View>
      <View style={s.timeRow}>
        <Small style={[s.timeLeft, { color: toneColor(tone) }]}>{left}</Small>
        {right ? <Small style={s.timeRight}>{right}</Small> : null}
      </View>
    </View>
  )
}

/**
 * The orange block at the top of a screen: its bar, a label, one big number
 * with its unit and plain facts under it. Red while a guard sells.
 */
export function Block(p: { bar: ReactNode; label?: string; amount?: string; unit?: string; facts?: string[]; selling?: boolean; children?: ReactNode }) {
  return (
    <View style={[s.block, p.selling && s.blockSelling]}>
      <View style={s.blockBar}>{p.bar}</View>
      {p.label ? <Small style={s.blockLabel}>{p.label}</Small> : null}
      {p.amount ? (
        <View style={s.amountLine}>
          <Text style={s.blockAmount}>{p.amount}</Text>
          <Text style={s.blockUnit}>{p.unit}</Text>
        </View>
      ) : null}
      {p.facts ? (
        <View accessibilityLiveRegion="polite" style={s.facts}>
          {p.facts.map((f, i) => (
            <View key={f} style={s.fact}>
              {i > 0 ? <View style={s.factRule} /> : null}
              <Small style={s.factText}>{f}</Small>
            </View>
          ))}
        </View>
      ) : null}
      {p.children}
    </View>
  )
}

/** Big words in ink on the block, for a screen that has no number to show. */
export const BlockText = ({ title, lead }: { title: string; lead?: string }) => (
  <View style={s.blockText}>
    <Text style={s.blockTitle}>{title}</Text>
    {lead ? <Text style={s.blockLead}>{lead}</Text> : null}
  </View>
)

/** The dark sheet that slides over the block. */
export const Sheet = ({ children, bottom = 0 }: { children: ReactNode; bottom?: number }) => (
  <View style={[s.sheet, { paddingBottom: space.l + bottom }]}>{children}</View>
)

/**
 * The bar on the orange block: a dark island across the top, the way a
 * phone's camera cut-out holds live state. The mark (or a back arrow), the name, the
 * cluster while it is not mainnet, and one action at the right end.
 */
export function Island(p: { title: string; cluster?: string; leading?: ReactNode; trailing?: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <View style={s.islandRow}>
      <Animated.View entering={reduce ? undefined : FadeIn.duration(180)} style={[s.island, !p.leading && s.islandMarkStart, !p.trailing && s.islandEnd]}>
        {p.leading ?? <Glyph size={22} color={color.brand} />}
        <Text style={s.islandTitle}>{p.title}</Text>
        {p.cluster ? (
          <>
            <View style={s.islandRule} />
            <Text style={s.islandCluster}>{p.cluster}</Text>
          </>
        ) : null}
        {p.trailing}
      </Animated.View>
    </View>
  )
}

/** Notices drop in at the top, clear of the buttons, and leave by themselves; a tap closes one. */
export function Notices() {
  const list = useSyncExternalStore(subscribeNotices, notices)
  const top = useSafeAreaInsets().top
  return (
    <View pointerEvents="box-none" style={[s.notices, { top: top + space.s }]}>
      {list.map((n) => (
        <Animated.View key={n.id} entering={FadeInUp.duration(220)} exiting={FadeOutUp.duration(180)}>
          <Pressable accessibilityRole="alert" onPress={() => dismissNotice(n.id)} style={s.notice}>
            <Icon name={n.tone === 'error' ? 'error-outline' : n.tone === 'safe' ? 'check-circle-outline' : 'info-outline'} size={22} tint={n.tone === 'error' ? color.tripped : n.tone === 'safe' ? color.safe : color.brand} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.noticeTitle}>{n.title}</Text>
              {n.body ? <Small style={{ color: color.text2 }}>{n.body}</Small> : null}
            </View>
          </Pressable>
        </Animated.View>
      ))}
    </View>
  )
}

export const s = StyleSheet.create({
  display: { fontFamily: font.head, fontSize: 32, lineHeight: 37, color: color.text, letterSpacing: -0.5 },
  heading: { fontFamily: font.head, fontSize: 25, lineHeight: 30, color: color.text, letterSpacing: -0.4 },
  title: { fontFamily: font.head, fontSize: 19, lineHeight: 24, color: color.text, letterSpacing: -0.2 },
  body: { fontFamily: font.body, fontSize: 15.5, lineHeight: 22, color: color.text },
  strong: { fontFamily: font.bodyBold },
  muted: { color: color.text2 },
  small: { fontFamily: font.body, fontSize: 13.5, lineHeight: 19, color: color.muted },
  amount: { fontFamily: font.amount, fontSize: 34, lineHeight: 40, color: color.text, letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  mono: { fontFamily: font.mono, fontSize: 13, color: color.text2 },
  mark: { backgroundColor: color.brand, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 50, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  buttonInner: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  main: { backgroundColor: color.brand },
  mainPressed: { backgroundColor: color.brandDeep },
  plain: { backgroundColor: 'transparent' },
  quiet: { backgroundColor: color.raised },
  danger: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#5A2A20' },
  otherPressed: { opacity: 0.75 },
  off: { opacity: 0.5 },
  buttonText: { fontFamily: font.bodyBold, fontSize: 16, letterSpacing: -0.1 },
  iconButton: { width: 40, height: 40, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: color.surface, borderRadius: radius.l, padding: space.m, gap: space.s },
  cardPressed: { backgroundColor: color.raised },
  row: { flexDirection: 'row', gap: space.m, paddingVertical: space.s },
  rowLabel: { width: 112 },
  rowValue: { flex: 1 },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: space.s },
  sectionTitle: { fontFamily: font.bodyBold, fontSize: 16, lineHeight: 22, color: color.text },
  sectionAction: { fontFamily: font.bodyBold, fontSize: 14, color: color.brand },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.m - 4, paddingVertical: space.m - 4, minHeight: 62 },
  listPressed: { opacity: 0.7 },
  listIcon: { width: 38, height: 38, borderRadius: radius.s, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: font.bodyBold, fontSize: 12.5 },
  disc: { alignItems: 'center', justifyContent: 'center' },
  discText: { fontFamily: font.head, fontSize: 15, color: color.text },
  tokenRow: { flexDirection: 'row', alignItems: 'center', gap: space.m - 4, paddingVertical: space.m - 4 },
  steps: { flexDirection: 'row', gap: 6 },
  stepBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: color.line },
  stepOn: { backgroundColor: color.brand },
  meter: { height: 4, borderRadius: 2, backgroundColor: color.line, overflow: 'hidden' },
  meterFill: { height: 4, borderRadius: 2 },
  skeleton: { backgroundColor: color.raised },
  actionBar: { flexDirection: 'row', gap: space.s },
  action: { flex: 1, alignItems: 'center', gap: 7 },
  actionPressed: { opacity: 0.8 },
  actionTile: { alignSelf: 'stretch', height: 52, borderRadius: radius.m, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: font.bodyBold, color: color.text2, fontSize: 12.5 },
  appHeader: { flexDirection: 'row', alignItems: 'center', gap: space.s + 2, paddingHorizontal: space.l - 4, minHeight: 52 },
  cluster: { fontFamily: font.bodyMedium, color: color.muted, fontSize: 14, marginRight: space.xs },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.s + 2, minHeight: 52 },
  topTitle: { flex: 1, textAlign: 'right', fontFamily: font.bodyMedium, fontSize: 14, color: color.muted, paddingRight: space.xs },
  heroAmount: { fontFamily: font.amount, fontSize: 46, lineHeight: 50, color: color.text, letterSpacing: -1, fontVariant: ['tabular-nums'], flexShrink: 1 },
  heroUnit: { fontFamily: font.amount, fontSize: 18, color: color.text2 },
  heroLine: { marginTop: space.s + 4, fontFamily: font.body, fontSize: 15.5, lineHeight: 22, color: color.text2 },
  timeTrack: { height: 8, borderRadius: 4, backgroundColor: color.surface, overflow: 'hidden' },
  timeFill: { height: 8, borderRadius: 4 },
  timeRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s, marginTop: space.s + 1 },
  timeLeft: { fontFamily: font.bodyBold },
  timeRight: { flex: 1, textAlign: 'right' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  short: { minHeight: 44 },
  numbered: { flexDirection: 'row', gap: space.m - 4, alignItems: 'flex-start', paddingVertical: space.m - 4 },
  numberedRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  numeral: { width: 26, paddingTop: 1, fontFamily: font.head, fontSize: 15, color: color.brand, fontVariant: ['tabular-nums'] },
  block: { backgroundColor: color.brand, paddingHorizontal: space.m, paddingBottom: space.xl + space.s },
  blockSelling: { backgroundColor: color.tripped },
  blockBar: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: space.xs },
  blockLabel: { marginTop: space.l, color: color.inkOnBrand, opacity: 0.7, fontFamily: font.bodyBold },
  amountLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  blockAmount: { fontFamily: font.amount, fontSize: 44, lineHeight: 52, color: color.inkOnBrand, letterSpacing: -1.4, fontVariant: ['tabular-nums'] },
  blockUnit: { fontFamily: font.bodyBold, fontSize: 18, color: color.inkOnBrand },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: space.xs },
  fact: { flexDirection: 'row', alignItems: 'center' },
  factRule: { width: 1, height: 12, backgroundColor: color.inkOnBrand, opacity: 0.35, marginHorizontal: space.s + 2 },
  factText: { color: color.inkOnBrand, fontFamily: font.bodyMedium, fontSize: 14 },
  sheet: {
    flex: 1,
    marginTop: -space.l,
    backgroundColor: color.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space.m,
    paddingTop: space.m + 2,
    gap: space.l,
  },
  blockText: { marginTop: space.xl, gap: space.s },
  blockTitle: { fontFamily: font.head, fontSize: 32, lineHeight: 38, letterSpacing: -0.9, color: color.inkOnBrand },
  blockLead: { fontFamily: font.bodyMedium, fontSize: 16, lineHeight: 23, color: color.inkOnBrand, opacity: 0.78 },
  islandRow: { flex: 1 },
  island: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s + 2,
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: color.bg,
    paddingLeft: space.xs,
    paddingRight: space.xs,
  },
  islandMarkStart: { paddingLeft: space.m },
  islandEnd: { paddingRight: space.m + 2 },
  islandTitle: { flex: 1, fontFamily: font.head, fontSize: 17, color: color.text, letterSpacing: -0.3 },
  islandRule: { width: 1, height: 14, backgroundColor: color.line },
  islandCluster: { fontFamily: font.bodyBold, fontSize: 13, color: color.brand },
  notices: { position: 'absolute', left: space.m, right: space.m, gap: space.s },
  notice: {
    flexDirection: 'row',
    gap: space.m - 4,
    alignItems: 'flex-start',
    backgroundColor: color.raised,
    borderRadius: radius.l,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.m - 2,
    elevation: 8,
  },
  noticeTitle: { fontFamily: font.bodyBold, fontSize: 15, color: color.text },
})
