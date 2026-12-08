// Guard a token you hold. First look: who holds it and who we would watch
// (found in the pool's chain history). Then what your wallet will show, and
// arming by holding the button, signed by the wallet or the key on this
// phone. A token the program would refuse says why.
import { type Address, address, getBase64Encoder } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CLASS_INSIDER, findGuardPda } from '@tellslip/sdk'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { TRUST, short, units } from '@/tellslip/format'
import { CLUSTER, useBags, useOwner } from '@/tellslip/hooks'
import { type Sheet, type SheetWallet, arm, nameOf, sheetFor } from '@/tellslip/market'
import { friendly, showNotice } from '@/tellslip/notice'
import { answerPrimer, haptic, notifyArmed, primerDue } from '@/tellslip/notify'
import { rpcFor } from '@/tellslip/rpc'
import { color, font, radius, space } from '@/tellslip/theme'
import { Body, Button, Card, Divider, Heading, HoldButton, Icon, Mark, Mono, Muted, Row, Section, Skeleton, SkeletonRow, Small, Steps, Strong, SupplyBar, TopBar } from '@/tellslip/ui'
import { firstLookLine, holderShares, mintSupply } from '@/tellslip/watch'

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
  const supply = useQuery({
    queryKey: ['supply', mint],
    queryFn: async () => {
      const { value } = await rpcFor(CLUSTER).getAccountInfo(address(mint), { encoding: 'base64' }).send()
      return value ? mintSupply(new Uint8Array(getBase64Encoder().encode(value.data[0]))) : 0n
    },
    enabled: !!mint,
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
      <TopBar icon="close" label="Close" title={`Guard ${symbol} on devnet`} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <View style={st.steps}>
        <Steps at={STEP_AT[step]} of={3} />
      </View>
      <ScrollView contentContainerStyle={st.body}>
        {step === 'sheet' && (
          <>
            <Heading>{`First look at ${symbol}`}</Heading>
            {sheet.isLoading || !owner ? (
              <>
                <Muted>{"Reading the pool's history on devnet. This takes a few seconds."}</Muted>
                <Skeleton width="100%" height={14} round />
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
            {s ? <Watched s={s} supply={supply.data} /> : null}
          </>
        )}
        {step === 'consent' && s && (
          <>
            <Heading>What you will see in your wallet</Heading>
            <Body>{`An approval for the Tellslip program to move ${label}, for 30 days.`}</Body>
            {capped ? <Muted>{`That is the most one guard may hold in the beta: 1% of the pool, worth up to 2 practice SOL.`}</Muted> : null}
            <View style={st.summary}>
              <Row label="Token" value={label} />
              <Row label="For" value="30 days, or until you revoke it" />
              <Row label="Pays to" value={<Mono>{short(s.ownerQuoteAccount)}</Mono>} />
            </View>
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
            <Icon name="notifications-active" size={40} tint={color.armed} />
            <Heading>See the receipt on your lock screen</Heading>
            <Body>When your guard sells, Tellslip shows what it sold and what it paid, even with the phone locked. No address is shown.</Body>
            <View style={st.lock}>
              <View style={st.note}>
                <Mark size={20} />
                <Small style={{ flex: 1, color: color.text2 }}>Tellslip</Small>
                <Small>now</Small>
              </View>
              <Strong>You are out</Strong>
              <Muted>{`0.94 practice SOL for ${label}. 4 s from the trigger to the sale.`}</Muted>
            </View>
            <Small>An example of the receipt.</Small>
          </>
        )}
      </ScrollView>

      <View style={st.foot}>
        {step === 'sheet' && s ? <Button label="Next" disabled={amount === 0n} onPress={() => setStep('consent')} /> : null}
        {step === 'sheet' && !s && !sheet.isLoading ? <Button label="Back" kind="plain" onPress={() => router.back()} /> : null}
        {step === 'consent' && <HoldButton label="Hold to arm" busyLabel="Arming" busy={busy} onDone={() => void go()} />}
        {step === 'primer' && (
          <>
            <Button label="Allow notifications" onPress={() => void answer(true)} />
            <Button label="Not now" kind="plain" onPress={() => void answer(false)} />
          </>
        )}
      </View>
    </SafeAreaView>
  )
}

function Watched({ s, supply }: { s: Sheet; supply?: bigint }) {
  const { insiders, early, latest } = wallets(s)
  const opened = new Date(s.createdAt * 1000)
  const h = supply ? holderShares(s.watched, BigInt(s.reserves.base), supply) : null
  return (
    <>
      {h ? (
        <View style={{ gap: space.m }}>
          <SupplyBar
            parts={[
              { label: 'Insiders', share: h.insiders, tint: color.armed },
              { label: 'Early buyers', share: h.early, tint: color.text2 },
              { label: 'In the pool', share: h.pool, tint: '#8A6F4E' },
              { label: 'Everyone else', share: h.rest, tint: '#5A4632' },
            ]}
          />
          <Body style={st.look}>{firstLookLine(h)}</Body>
        </View>
      ) : (
        <Skeleton width="100%" height={14} round />
      )}
      <Section title="Who we would watch" />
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
  screen: { flex: 1, backgroundColor: color.bg },
  steps: { paddingVertical: space.xs, paddingHorizontal: space.l - 4 },
  body: { gap: space.m + 4, paddingVertical: space.m, paddingHorizontal: space.l - 4 },
  foot: { paddingHorizontal: space.l - 4, paddingTop: space.s, paddingBottom: space.s, gap: space.s },
  look: { fontFamily: font.bodyMedium },
  summary: { backgroundColor: color.surface, borderRadius: radius.l, paddingHorizontal: space.m, paddingVertical: space.s },
  lock: { backgroundColor: color.raised, borderRadius: radius.l, padding: space.m, gap: space.xs },
  cols: { gap: space.s },
  col: { gap: space.s },
  item: { flexDirection: 'row', gap: space.s, alignItems: 'flex-start' },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  wallet: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.s + 2 },
  colHead: { fontFamily: font.bodyBold, color: color.text2 },
  trust: { fontFamily: font.bodyBold },
})
