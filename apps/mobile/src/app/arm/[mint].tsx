// Guard a token you hold: who we would watch (found in the pool's chain
// history), what your wallet will show, then arming, signed by the wallet or
// the key on this phone. A token the program would refuse says why.
import { type Address, address } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CLASS_INSIDER, findGuardPda } from '@tellslip/sdk'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { TRUST, short, units } from '@/tellslip/format'
import { useBags, useOwner } from '@/tellslip/hooks'
import { type Sheet, type SheetWallet, arm, nameOf, sheetFor } from '@/tellslip/market'
import { friendly, showNotice } from '@/tellslip/notice'
import { answerPrimer, haptic, notifyArmed, primerDue } from '@/tellslip/notify'
import { color, font, space } from '@/tellslip/theme'
import { Body, Button, Card, ClusterBadge, Divider, Heading, Icon, IconButton, Mark, Mono, Muted, Row, SkeletonRow, Small, Steps, Strong, Title } from '@/tellslip/ui'

type Step = 'sheet' | 'consent' | 'primer'
const STEP_AT: Record<Step, number> = { sheet: 1, consent: 2, primer: 3 }

const SOURCE: Record<string, string> = {
  creator: 'Created the coin',
  recipient: 'Got coins before trading opened',
  first_slots: 'Bought in the first two slots',
  early_buyer: 'Large holder who bought early',
}

/** "8 s" or "4 min" after the pool opened. */
const after = (secs: number) => (secs < 120 ? `${secs} s` : `${Math.round(secs / 60)} min`)

function wallets(s: Sheet) {
  const insiders = s.watched.filter((w) => w.class === CLASS_INSIDER)
  const early = s.watched.filter((w) => w.class !== CLASS_INSIDER)
  const latest = Math.max(0, ...early.map((w) => w.firstBuySecs ?? 0))
  return { insiders, early, latest }
}

export default function Arm() {
  const { mint } = useLocalSearchParams<{ mint: string }>()
  const { owner, ownerNow } = useOwner()
  const bags = useBags(owner)
  const qc = useQueryClient()
  const [step, setStep] = useState<Step>('sheet')
  const [busy, setBusy] = useState(false)
  const sheet = useQuery({
    queryKey: ['sheet', mint, owner],
    queryFn: () => sheetFor(address(mint), owner!),
    enabled: !!owner && !!mint,
    staleTime: 60_000,
  })
  const symbol = nameOf(mint) ?? short(mint)
  const bag = bags.data?.find((b) => b.mint === mint)
  const s = sheet.data && !('refused' in sheet.data) ? sheet.data : null
  const refused = sheet.data && 'refused' in sheet.data ? sheet.data.refused : null
  const amount = s && bag ? (bag.amount < BigInt(s.maxAmount) ? bag.amount : BigInt(s.maxAmount)) : 0n
  const label = `${units(amount, bag?.decimals ?? 6, 0)} ${symbol}`
  const capped = !!s && !!bag && bag.amount > BigInt(s.maxAmount)

  const done = async () => {
    const [guard] = await findGuardPda({ owner: owner as Address, mint: address(mint) })
    await qc.invalidateQueries({ queryKey: ['guards'] })
    router.replace({ pathname: '/guard/[address]', params: { address: guard } })
  }

  const go = async () => {
    if (!s) return
    setBusy(true)
    try {
      await arm(await ownerNow(), s, amount)
      void haptic.armed()
      if (await primerDue()) setStep('primer')
      else {
        void notifyArmed(label)
        await done()
      }
    } catch (e) {
      void haptic.refused()
      showNotice({ title: 'The guard was not armed', body: friendly(e), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const answer = async (allow: boolean) => {
    if ((await answerPrimer(allow)) && allow) await notifyArmed(label)
    await done()
  }

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.bar}>
        <IconButton name="close" label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Title style={{ flex: 1 }}>{`Guard ${symbol}`}</Title>
        <ClusterBadge label="Devnet" />
      </View>
      <View style={st.steps}>
        <Steps at={STEP_AT[step]} of={3} />
      </View>
      <ScrollView contentContainerStyle={st.body}>
        {step === 'sheet' && (
          <>
            <Heading>Who we would watch</Heading>
            {sheet.isLoading || !owner ? (
              <>
                <Muted>{"Reading the pool's history on devnet. This takes a few seconds."}</Muted>
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
              </>
            ) : null}
            {sheet.error ? <Body>{friendly(sheet.error)}</Body> : null}
            {refused ? (
              <Card>
                <Strong>This token cannot be guarded</Strong>
                <Body>{refused}</Body>
              </Card>
            ) : null}
            {s ? <Watched s={s} /> : null}
          </>
        )}
        {step === 'consent' && s && (
          <>
            <Heading>What you will see in your wallet</Heading>
            <Body>{`An approval for the Tellslip program to move ${label}, for 30 days.`}</Body>
            {capped ? <Muted>{`That is the most one guard may hold in the beta: 1% of the pool, worth up to 2 practice SOL.`}</Muted> : null}
            <View style={st.cols}>
              <Card style={st.col}>
                <Body style={st.colHead}>Can</Body>
                {[`Sell the ${label} you armed`, 'Only after the watched wallets dump', 'Pay only your own account'].map((t) => (
                  <View key={t} style={st.item}>
                    <Icon name="check" size={18} tint={color.safe} />
                    <Body style={{ flex: 1 }}>{t}</Body>
                  </View>
                ))}
              </Card>
              <Card style={st.col}>
                <Body style={st.colHead}>Cannot</Body>
                {['Move any other token', 'Sell before the trigger', 'Send the proceeds anywhere else'].map((t) => (
                  <View key={t} style={st.item}>
                    <Icon name="close" size={18} tint={color.text2} />
                    <Body style={{ flex: 1 }}>{t}</Body>
                  </View>
                ))}
              </Card>
            </View>
            <Body style={st.trust}>{TRUST}</Body>
          </>
        )}
        {step === 'primer' && (
          <>
            <Icon name="notifications-active" size={40} tint={color.brand} />
            <Heading>See the receipt on your lock screen</Heading>
            <Body>When your guard sells, Tellslip shows what it sold and what it paid, even with the phone locked. No address is shown.</Body>
            <Card>
              <View style={st.note}>
                <Mark size={22} />
                <Small style={{ flex: 1 }}>Tellslip</Small>
                <Small>now</Small>
              </View>
              <Strong>You are out</Strong>
              <Muted>{`0.94 practice SOL for ${label}. 4 s from the trigger to the sale.`}</Muted>
            </Card>
            <Small>An example of the receipt.</Small>
          </>
        )}
      </ScrollView>

      {step === 'sheet' && s ? <Button label="Next" disabled={amount === 0n} onPress={() => setStep('consent')} /> : null}
      {step === 'sheet' && !s && !sheet.isLoading ? <Button label="Back" kind="plain" onPress={() => router.back()} /> : null}
      {step === 'consent' && <Button label="Arm" busy={busy} onPress={() => void go()} />}
      {step === 'primer' && (
        <>
          <Button label="Allow notifications" onPress={() => void answer(true)} />
          <Button label="Not now" kind="plain" onPress={() => void answer(false)} />
        </>
      )}
    </SafeAreaView>
  )
}

function Watched({ s }: { s: Sheet }) {
  const { insiders, early, latest } = wallets(s)
  const opened = new Date(s.createdAt * 1000)
  return (
    <>
      <View>
        <Row label="Insiders" value={`${insiders.length} wallets: the creator and who got coins before trading`} />
        {early.length ? <Row label="Early buyers" value={`${early.length} large holders who bought in the first ${after(latest)}`} /> : null}
        <Row label="Trigger" value="Insiders down 25%, or early buyers leaving" />
        <Row label="Floor" value="At least 94% of the fair price, averaged after the trigger" />
      </View>
      <View>
        {s.watched.map((w: SheetWallet) => (
          <View key={w.account}>
            <View style={st.wallet}>
              <View style={{ flex: 1, gap: 2 }}>
                <Mono>{short(w.owner)}</Mono>
                <Small>{SOURCE[w.source] ?? w.source}</Small>
              </View>
              <Small>{w.class === CLASS_INSIDER ? 'Insider' : 'Early buyer'}</Small>
            </View>
            <Divider />
          </View>
        ))}
      </View>
      <Muted>{`From the pool's transactions on devnet since it opened, ${opened.toLocaleString()}.`}</Muted>
    </>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.m, gap: space.s },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.s },
  steps: { paddingVertical: space.xs },
  body: { gap: space.m, paddingVertical: space.m },
  cols: { gap: space.s },
  col: { gap: space.s },
  item: { flexDirection: 'row', gap: space.s, alignItems: 'flex-start' },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  wallet: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.s + 2 },
  colHead: { fontFamily: font.bodyBold, color: color.text2 },
  trust: { fontFamily: font.bodyBold },
})
