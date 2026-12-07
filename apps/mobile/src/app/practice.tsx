// Practice guard on devnet: a practice coin, the sheet, what the wallet will
// show, arming (signed by the connected wallet, or by a session key on this
// phone without one), the insiders' dump, and the sale by the keeper.
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CLASS_INSIDER } from '@tellslip/sdk'

import { TRUST, oneShotFact, short, units } from '@/tellslip/format'
import { answerPrimer, haptic, notifyArmed, notifyHolding, notifyReceipt, notifySelling, primerDue } from '@/tellslip/notify'
import { guardsOf, revokeAll } from '@/tellslip/guards'
import { type Lease, type Owner, type Phase, arm, dump, follow, lease, oneShot, ownerOf } from '@/tellslip/practice'
import { rpcFor } from '@/tellslip/rpc'
import { saveReceipt } from '@/tellslip/storage'
import type { SignTransactions } from '@/tellslip/send'
import { color, font, space } from '@/tellslip/theme'
import { Amount, Body, Button, Card, ClusterBadge, Divider, Heading, Icon, IconButton, Mark, Meter, Mono, Muted, Row, Small, State, Steps, Strong, Title } from '@/tellslip/ui'

type Step = 'intro' | 'sheet' | 'consent' | 'primer' | 'armed' | 'holding' | 'tripped' | 'selling'
const STEP_AT: Record<Step, number> = { intro: 1, sheet: 2, consent: 3, primer: 3, armed: 4, holding: 4, tripped: 4, selling: 4 }

export default function Practice() {
  const [step, setStep] = useState<Step>('intro')
  const [busy, setBusy] = useState(false)
  const [l, setLease] = useState<Lease | null>(null)
  const [left, setLeft] = useState(0)
  const [holdTotal, setHoldTotal] = useState(0)
  const [oneShotLeft, setOneShotLeft] = useState<bigint | null>(null)
  const owner = useRef<Owner | null>(null)
  const wallet = useMobileWallet()
  const connected = wallet.account?.address
  const ownerNow = () => ownerOf(connected ? { address: connected, sign: wallet.signTransactions as SignTransactions } : undefined)

  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      void haptic.refused()
      Alert.alert('That did not work', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const insiders = l?.watched.filter((w) => w.class === CLASS_INSIDER).length ?? 0
  const early = (l?.watched.length ?? 0) - insiders
  const amount = l ? units(BigInt(l.amount), 6, 0) : ''

  // Between reads of the guard, the hold counts down a second at a time.
  useEffect(() => {
    if (step !== 'holding' || left <= 0) return
    const t = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(t)
  }, [step, left])

  const revoke = () =>
    run(async () => {
      const o = owner.current ?? (await ownerNow())
      const gs = await guardsOf(rpcFor('devnet'), o.signer.address)
      if (gs.length) await o.send([await revokeAll(o.signer, gs)])
      setStep('intro')
      setLease(null)
    })

  // "Revoke all" from the guard's notification lands here.
  const { revoke: revokeAsked } = useLocalSearchParams<{ revoke?: string }>()
  const asked = useRef(false)
  useEffect(() => {
    if (revokeAsked === '1' && !asked.current) {
      asked.current = true
      void revoke()
    }
  })

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <View style={st.bar}>
        <IconButton name="close" label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Title style={{ flex: 1 }}>Practice</Title>
        <ClusterBadge label="Devnet" />
      </View>
      <View style={st.steps}>
        <Steps at={STEP_AT[step]} of={4} />
      </View>
      <ScrollView contentContainerStyle={st.body}>
        {step === 'intro' && (
          <>
            <Heading>Practice guard</Heading>
            <Body>You get a practice coin on devnet. You arm a guard on it, then make its insiders sell and watch the guard get you out.</Body>
            <Card>
              <Row label="1. Coin" value="100,000 PRAC in a real devnet pool" />
              <Row label="2. Sheet" value="Who the guard would watch" />
              <Row label="3. Arm" value="What your wallet will show, then arm" />
              <Row label="4. Dump" value="The insiders sell, the guard sells first" />
            </Card>
            <Muted>
              {connected
                ? `The coin goes to your wallet ${short(connected)}, and your wallet signs the guard.`
                : 'No wallet connected: a key kept on this phone signs instead.'}
            </Muted>
          </>
        )}
        {step === 'sheet' && l && (
          <>
            <Heading>Who we would watch</Heading>
            <View>
              <Row label="Insiders" value={`${insiders} wallets: the creator and the first buyers`} />
              <Row label="Early buyers" value={`${early} large holders who bought near the opening price`} />
              <Row label="Floor" value="At least 94% of the fair price, averaged after the trigger" />
              {oneShotLeft !== null && <Row label="One sale" value={oneShotFact(oneShotLeft)} />}
            </View>
            <View>
              {l.watched.map((w, i) => (
                <View key={`${w.account}-${i}`}>
                  <View style={st.wallet}>
                    <Mono>{short(w.account)}</Mono>
                    <Small>{w.class === CLASS_INSIDER ? 'Insider' : 'Early buyer'}</Small>
                  </View>
                  <Divider />
                </View>
              ))}
            </View>
            <Muted>On mainnet these rows come from chain data and CoinGecko, each with the time it was read.</Muted>
          </>
        )}
        {step === 'consent' && l && (
          <>
            <Heading>What you will see in your wallet</Heading>
            <Body>An approval for the Tellslip program to move {amount} PRAC, for 30 days.</Body>
            <View style={st.cols}>
              <Card style={st.col}>
                <Body style={st.colHead}>Can</Body>
                {[`Sell the ${amount} PRAC you armed`, 'Only after the watched wallets dump', 'Pay only your own account'].map((t) => (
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
              <Muted>{`0.09 practice SOL for ${amount} PRAC. 6 s from the insiders' sale to yours.`}</Muted>
            </Card>
            <Small>An example of the receipt.</Small>
          </>
        )}
        {(step === 'armed' || step === 'holding' || step === 'tripped' || step === 'selling') && l && (
          <>
            <State label={step === 'armed' ? 'Armed' : 'The wallets you watch started selling'} tone={step === 'armed' ? 'armed' : 'tripped'} />
            <Amount>{step === 'holding' && left > 0 ? `Sells in ${left} s` : `${amount} PRAC`}</Amount>
            {step === 'holding' && holdTotal > 0 ? <Meter value={1 - left / holdTotal} tone="tripped" /> : null}
            <Body>
              {step === 'armed'
                ? `Watching ${l.watched.length} wallets. In practice you set off the dump yourself.`
                : step === 'holding'
                  ? `The program waits out its hold, then the keeper sells your ${amount} PRAC.`
                  : 'The keeper is selling your armed amount now, at no less than the floor.'}
            </Body>
            {step === 'armed' && (
              <Card>
                <Strong>When you tap the button</Strong>
                {[
                  'The two insiders sell 90% of their coins into the pool.',
                  'The program sees their balance fall past 25% and waits out a short hold.',
                  `The keeper sells your ${amount} PRAC at no less than the floor and you get the receipt.`,
                ].map((t, i) => (
                  <View key={t} style={st.item}>
                    <Small style={st.num}>{String(i + 1)}</Small>
                    <Body style={{ flex: 1 }}>{t}</Body>
                  </View>
                ))}
              </Card>
            )}
          </>
        )}
      </ScrollView>

      {step === 'intro' && (
        <Button
          label="Get a practice coin"
          busy={busy}
          onPress={() =>
            run(async () => {
              owner.current = await ownerNow()
              const l = await lease(owner.current.signer.address)
              setOneShotLeft(await oneShot(l).catch(() => null))
              setLease(l)
              setStep('sheet')
            })
          }
        />
      )}
      {step === 'sheet' && <Button label="Next" onPress={() => setStep('consent')} />}
      {step === 'primer' && (
        <>
          <Button
            label="Allow notifications"
            onPress={() =>
              run(async () => {
                if (await answerPrimer(true)) await notifyArmed(`${amount} PRAC`)
                setStep('armed')
              })
            }
          />
          <Button
            label="Not now"
            kind="plain"
            onPress={() =>
              run(async () => {
                await answerPrimer(false)
                setStep('armed')
              })
            }
          />
        </>
      )}
      {step === 'consent' && (
        <Button
          label="Arm"
          busy={busy}
          onPress={() =>
            run(async () => {
              await arm(owner.current!.signer, l!, owner.current!.send)
              void haptic.armed()
              void notifyArmed(`${amount} PRAC`)
              setStep((await primerDue()) ? 'primer' : 'armed')
            })
          }
        />
      )}
      {step === 'armed' && (
        <Button
          label="Make the insiders sell"
          busy={busy}
          onPress={() =>
            run(async () => {
              const sigs = await dump()
              const label = `${amount} PRAC`
              const onPhase = (p: Phase, secondsLeft?: number) => {
                if (p === 'holding') {
                  setLeft(secondsLeft!)
                  setHoldTotal((t) => Math.max(t, secondsLeft!))
                  setStep('holding')
                  void notifyHolding(label, secondsLeft!)
                } else if (p === 'tripped' || p === 'sold') {
                  setStep(p === 'tripped' ? 'tripped' : 'selling')
                  if (p === 'tripped') void notifySelling(label)
                } else {
                  setStep('armed')
                  void notifyArmed(label)
                }
              }
              const r = await follow(owner.current!.signer.address, l!, sigs, onPhase)
              const params = {
                amount: r.amount.toString(),
                proceeds: r.proceeds.toString(),
                ifHeld: r.ifHeld.toString(),
                sale: r.saleSignature ?? '',
                seconds: r.seconds === null ? '' : String(r.seconds),
                cluster: r.cluster,
              }
              saveReceipt({ at: Date.now(), ...params })
              void haptic.receipt()
              void notifyReceipt({
                proceeds: `${units(r.proceeds, 9, 4)} practice SOL`,
                amount: label,
                seconds: params.seconds,
                url: `/receipt?${new URLSearchParams(params).toString()}`,
              })
              router.replace({ pathname: '/receipt', params })
            })
          }
        />
      )}
      <Button label="Revoke all" kind="danger" onPress={revoke} />
    </SafeAreaView>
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
  num: { width: 18, paddingTop: 2, fontFamily: font.bodyBold, color: color.brand },
  wallet: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.s + 2 },
  colHead: { fontFamily: font.bodyBold, color: color.text2 },
  trust: { fontFamily: font.bodyBold },
})
