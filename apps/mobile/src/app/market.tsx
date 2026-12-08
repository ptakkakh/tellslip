// The devnet market: test funds from the faucet, and coins to buy in real
// devnet pools. Buying is a plain swap signed by the wallet, or by the key on
// this phone without one; the coin then sits in the bags list like any other.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { short, units } from '@/tellslip/format'
import { useBags, useOwner } from '@/tellslip/hooks'
import { type MarketCoin, buy, faucet, isQuote, marketCoins, price } from '@/tellslip/market'
import { friendly, showNotice } from '@/tellslip/notice'
import { haptic } from '@/tellslip/notify'
import { color, font, radius, space } from '@/tellslip/theme'
import { Body, Button, Card, Display, Muted, Section, SkeletonRow, Small, Title, TokenIcon, TopBar } from '@/tellslip/ui'

const QUOTE = 1_000_000_000n
/** What one tap buys with, in practice SOL. */
const SPEND = [1n, 2n]

export default function Market() {
  const { owner, connected, ownerNow } = useOwner()
  const bags = useBags(owner)
  const coins = useQuery({ queryKey: ['market'], queryFn: marketCoins, refetchInterval: 15_000 })
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const quote = (bags.data ?? []).filter((b) => isQuote(b.mint)).reduce((s, b) => s + b.amount, 0n)

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key)
    try {
      await f()
      await qc.invalidateQueries({ queryKey: ['bags'] })
      await qc.invalidateQueries({ queryKey: ['market'] })
    } catch (e) {
      void haptic.refused()
      showNotice({ title: 'That did not work', body: friendly(e), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const get = () =>
    run('faucet', async () => {
      const o = await ownerNow()
      const out = await faucet(o.signer.address)
      showNotice({ title: 'Test funds sent', body: `${units(BigInt(out.amount), 9, 2)} practice SOL, and a little SOL for fees.`, tone: 'safe' })
    })

  const purchase = (c: MarketCoin, spend: bigint) =>
    run(`${c.mint}-${spend}`, async () => {
      const o = await ownerNow()
      const { expected } = await buy(o, c, spend * QUOTE)
      void haptic.armed()
      showNotice({ title: `Bought ${c.symbol}`, body: `About ${units(expected, 6, 0)} ${c.symbol}. Guard it from your tokens.`, tone: 'safe' })
      router.back()
    })

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom']}>
      <TopBar icon="close" label="Close" title="Devnet market" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <ScrollView contentContainerStyle={st.body}>
        <Display>Buy a coin, then guard it</Display>
        <Body style={st.lead}>These coins trade in real Raydium pools on devnet. Their creator and insiders are wallets Tellslip runs: a few minutes after you arm a guard on a coin, they start selling on their own.</Body>

        <View style={st.funds}>
          <Small>Test funds</Small>
          <View style={st.fundsLine}>
            <Title style={st.fundsAmount}>{quote > 0n ? units(quote, 9, 4) : 'None yet'}</Title>
            {quote > 0n ? <Small style={{ color: color.text2 }}>Practice SOL</Small> : null}
          </View>
          <Small style={st.caption}>
            {connected ? `Sent to your wallet ${short(connected)}.` : 'Sent to the key kept on this phone. Connect a wallet to use it instead.'}
          </Small>
          <Button label="Get test funds" kind={quote > 0n ? 'quiet' : undefined} busy={busy === 'faucet'} onPress={get} />
        </View>

        <View style={{ gap: space.s }}>
          <Section title="Coins" />
          {coins.isLoading ? (
            <>
              <SkeletonRow />
              <SkeletonRow />
            </>
          ) : null}
          {coins.error ? <Small>Could not read the market. Pull back and try again.</Small> : null}
          {(coins.data ?? []).map((c) => (
            <Card key={c.mint} style={st.coin}>
              <View style={st.coinHead}>
                <TokenIcon kind="other" market symbol={c.symbol} mint={c.mint} size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Title>{c.symbol}</Title>
                  <Small>{`${price(c).toPrecision(3)} practice SOL each`}</Small>
                </View>
              </View>
              <Small>{`Pool: ${units(BigInt(c.quote), 9, 0)} practice SOL, ${units(BigInt(c.base), 6, 0)} ${c.symbol}`}</Small>
              <View style={st.buys}>
                {SPEND.map((s) => (
                  <View key={String(s)} style={{ flex: 1 }}>
                    <Button
                      label={`Buy with ${s}`}
                      kind="quiet"
                      disabled={quote < s * QUOTE || busy !== null}
                      busy={busy === `${c.mint}-${s}`}
                      onPress={() => purchase(c, s)}
                    />
                  </View>
                ))}
              </View>
            </Card>
          ))}
        </View>
        <Muted>Practice SOL and these coins have no value. On mainnet you buy anywhere, and the guard works the same way.</Muted>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { gap: space.l, paddingTop: space.s, paddingBottom: space.l, paddingHorizontal: space.l - 4 },
  lead: { color: color.text2, marginTop: -space.s },
  funds: { backgroundColor: color.surface, borderRadius: radius.l, padding: space.m, gap: space.xs },
  fundsLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  fundsAmount: { fontFamily: font.amount, fontSize: 26, lineHeight: 32 },
  caption: { paddingBottom: space.s },
  coin: { gap: space.m - 4 },
  coinHead: { flexDirection: 'row', alignItems: 'center', gap: space.m - 4 },
  buys: { flexDirection: 'row', gap: space.s },
})
