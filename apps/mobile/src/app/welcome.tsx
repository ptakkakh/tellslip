// The first start, shown once: three pages you swipe through, each with a
// small working piece of the app (the guard's bar, who holds a coin, a slip
// that prints), then the trust sentence and the ways in.
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router } from 'expo-router'
import { type ComponentRef, type ReactNode, useRef, useState } from 'react'
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { Wordmark } from '@/tellslip/brand'
import { TRUST } from '@/tellslip/format'
import { Cut, PaperAmount, PaperSmall, Slip, SlipLine, Stamp } from '@/tellslip/slip'
import { setWelcomed } from '@/tellslip/storage'
import { color, font, space } from '@/tellslip/theme'
import { Body, Button, Display, Hero, Mark, Press, Small, Steps, SupplyBar, TimeBar } from '@/tellslip/ui'

/** Page one: a guard as the home screen shows it, its bar filling in. */
function GuardDemo({ on }: { on: boolean }) {
  return (
    <View style={st.demo}>
      <Hero amount="1,240,000" unit="KILN" line="Insiders down 4% of the 25% that sets it off." />
      <TimeBar fill={on ? 0.14 : 0} tone="armed" left="Guarded" right="26 days left" />
    </View>
  )
}

/** Page two: who holds the coin, the part a guard watches in amber. */
const HoldersDemo = () => (
  <View style={st.demo}>
    <SupplyBar
      parts={[
        { label: 'Creator and first buyers', share: 0.38, tint: color.armed },
        { label: 'Large early holders', share: 0.21, tint: color.text2 },
        { label: 'Everyone else', share: 0.41, tint: '#5A4632' },
      ]}
    />
  </View>
)

/** Page three: an example slip that prints when the page comes up. */
function SlipDemo({ on }: { on: boolean }) {
  const [stamped, setStamped] = useState(false)
  return (
    <View style={st.demo}>
      {on ? (
        <Slip print onPrinted={() => setStamped(true)}>
          <View style={st.slipTop}>
            <PaperSmall>Example slip</PaperSmall>
            <Stamp text="SOLD" show={stamped} />
          </View>
          <PaperAmount>0.9224</PaperAmount>
          <PaperSmall>practice SOL for 876,733 FERN</PaperSmall>
          <Cut />
          <SlipLine label="If you had held" value="0.4100" />
          <SlipLine label="Kept by leaving" value="0.5124" tint={color.stamp} />
        </Slip>
      ) : null}
    </View>
  )
}

type Page = { title: string; text: string; demo: (on: boolean) => ReactNode }

const PAGES: Page[] = [
  {
    title: 'Sell before the insiders finish',
    text: 'A guard on your coin watches the wallets that can crash it, and gets you out when they start dumping.',
    demo: (on) => <GuardDemo on={on} />,
  },
  {
    title: 'It watches who can crash it',
    text: 'The creator, the first buyers and the large early holders, read from chain. You see each one before you arm.',
    demo: () => <HoldersDemo />,
  },
  {
    title: 'Out first, with a slip',
    text: 'A Solana program sells only what you armed, at no less than its floor, and pays you. The slip says what leaving kept.',
    demo: (on) => <SlipDemo on={on} />,
  },
]

export default function Welcome() {
  const wallet = useMobileWallet()
  const { width } = useWindowDimensions()
  const [page, setPage] = useState(0)
  const pager = useRef<ComponentRef<typeof ScrollView>>(null)
  const last = page === PAGES.length - 1
  const to = (i: number) => {
    pager.current?.scrollTo({ x: i * width, animated: true })
    setPage(i)
  }
  const go = (where: '/' | '/market') => {
    setWelcomed()
    router.replace('/')
    if (where === '/market') router.push('/market')
  }
  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.top}>
        <Mark size={30} />
        <Wordmark height={16} color={color.text} />
        <View style={{ flex: 1 }} />
        {last ? (
          <Small>Devnet</Small>
        ) : (
          <Press label="Skip" role="link" hitSlop={10} onPress={() => to(PAGES.length - 1)}>
            <Small style={st.skip}>Skip</Small>
          </Press>
        )}
      </View>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {PAGES.map((p, i) => (
          <View key={p.title} style={[st.page, { width }]} accessibilityElementsHidden={i !== page} importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}>
            <View style={st.stage}>{p.demo(i <= page)}</View>
            <Display style={st.title}>{p.title}</Display>
            <Body style={st.text}>{p.text}</Body>
            {i === PAGES.length - 1 ? <Body style={st.trust}>{TRUST}</Body> : null}
          </View>
        ))}
      </ScrollView>
      <View style={st.foot}>
        <Steps at={page + 1} of={PAGES.length} />
        {last ? (
          <>
            <Button label="Try it on devnet" onPress={() => go('/market')} />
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
          </>
        ) : (
          <Button label="Next" onPress={() => to(page + 1)} />
        )}
      </View>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.s + 2, paddingHorizontal: space.l - 4, minHeight: 52 },
  skip: { fontFamily: font.bodyBold, color: color.text2, fontSize: 14 },
  page: { paddingHorizontal: space.l - 4, paddingTop: space.m },
  stage: { flex: 1, justifyContent: 'center', minHeight: 220 },
  demo: { gap: space.l - 4 },
  slipTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
  title: { fontSize: 29, lineHeight: 34 },
  text: { color: color.text2, marginTop: space.s + 4 },
  trust: { fontFamily: font.bodyBold, marginTop: space.m, fontSize: 14.5, lineHeight: 21 },
  foot: { paddingHorizontal: space.l - 4, paddingTop: space.l, paddingBottom: space.s, gap: space.s },
})
