// Practice guard on devnet: a practice coin, the sheet, what the wallet will
// show, arming (signed by the connected wallet, or by a session key on this
// phone without one), the insiders' dump, and the sale by the keeper.
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CLASS_INSIDER } from '@tellslip/sdk'

import { oneShotFact, short, units } from '@/tellslip/format'
import { answerPrimer, haptic, notifyArmed, notifyHolding, notifyReceipt, notifySelling, primerDue } from '@/tellslip/notify'
import { guardsOf, revokeAll } from '@/tellslip/guards'
import { type Lease, type Owner, type Phase, arm, dump, follow, lease, oneShot, ownerOf } from '@/tellslip/practice'
import { rpcFor } from '@/tellslip/rpc'
import type { SignTransactions } from '@/tellslip/send'
import { color, font, space } from '@/tellslip/theme'
import { Amount, Body, Button, Heading, Muted, Row } from '@/tellslip/ui'

type Step = 'intro' | 'sheet' | 'consent' | 'primer' | 'armed' | 'holding' | 'tripped' | 'selling'
const TRUST = 'Can sell only what you armed, only after the wallets you watch start dumping, paying only you.'

export default function Practice() {
  const [step, setStep] = useState<Step>('intro')
  const [busy, setBusy] = useState(false)
  const [l, setLease] = useState<Lease | null>(null)
  const [left, setLeft] = useState(0)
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
      <Muted style={st.badge}>Practice on devnet</Muted>
      <ScrollView contentContainerStyle={st.body}>
        {step === 'intro' && (
          <>
            <Heading>Practice guard</Heading>
            <Body>You get a practice coin on devnet. You arm a guard on it, then make its insiders sell and watch the guard get you out.</Body>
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
            <Muted>On mainnet these rows come from chain data and CoinGecko, each with the time it was read.</Muted>
          </>
        )}
        {step === 'consent' && l && (
          <>
            <Heading>What you will see in your wallet</Heading>
            <Body>An approval for the Tellslip program to move {amount} PRAC, for 30 days.</Body>
            <View style={st.cols}>
              <View style={st.col}>
                <Body style={st.colHead}>Can</Body>
                <Body>Sell the {amount} PRAC you armed</Body>
                <Body>Only after the watched wallets dump</Body>
                <Body>Pay only your own account</Body>
              </View>
              <View style={st.col}>
                <Body style={st.colHead}>Cannot</Body>
                <Body>Move any other token</Body>
                <Body>Sell before the trigger</Body>
                <Body>Send the proceeds anywhere else</Body>
              </View>
            </View>
            <Body style={st.trust}>{TRUST}</Body>
          </>
        )}
        {step === 'primer' && (
          <>
            <Heading>See the receipt on your lock screen</Heading>
            <Body>When your guard sells, Tellslip shows what it sold and what it paid, even with the phone locked. No address is shown.</Body>
          </>
        )}
        {(step === 'armed' || step === 'holding' || step === 'tripped' || step === 'selling') && l && (
          <>
            <Body style={{ color: step === 'armed' ? color.armed : color.tripped, fontFamily: font.bodyBold }}>
              {step === 'armed' ? 'Armed' : 'The wallets you watch started selling'}
            </Body>
            <Amount>{step === 'holding' && left > 0 ? `Sells in ${left} s` : `${amount} PRAC`}</Amount>
            <Body>
              {step === 'armed'
                ? `Watching ${l.watched.length} wallets. In practice you set off the dump yourself.`
                : step === 'holding'
                  ? `The program waits out its hold, then the keeper sells your ${amount} PRAC.`
                  : 'The keeper is selling your armed amount now, at no less than the floor.'}
            </Body>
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
  badge: { paddingTop: space.m },
  body: { gap: space.m, paddingVertical: space.m },
  cols: { flexDirection: 'row', gap: space.m },
  col: { flex: 1, gap: space.s },
  colHead: { fontFamily: font.bodyBold, color: color.text2 },
  trust: { fontFamily: font.bodyBold },
})
