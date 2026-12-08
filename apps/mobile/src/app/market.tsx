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
import { color, space } from '@/tellslip/theme'
import { Body, Button, Card, ClusterBadge, Heading, IconButton, Muted, Row, Section, SkeletonRow, Small, Strong, Title, TokenIcon } from '@/tellslip/ui'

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
      <View style={st.bar}>
        <IconButton name="close" label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Title style={{ flex: 1 }}>Devnet market</Title>
        <ClusterBadge label="Devnet" />
      </View>
      <ScrollView contentContainerStyle={st.body}>
        <Heading>Buy a coin, then guard it</Heading>
        <Body>These coins trade in real Raydium pools on devnet. Their creator and insiders are wallets Tellslip runs: a few minutes after you arm a guard on a coin, they start selling on their own.</Body>

        <View>
          <Section title="Test funds" />
          <Row label="Practice SOL" value={quote > 0n ? units(quote, 9, 4) : 'None yet'} />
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
                <TokenIcon kind="other" market symbol={c.symbol} mint={c.mint} size={32} />
                <Strong style={{ flex: 1 }}>{c.symbol}</Strong>
                <Small>{`${price(c).toPrecision(3)} practice SOL each`}</Small>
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
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.m, gap: space.s },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.s },
  body: { gap: space.l, paddingVertical: space.m },
  caption: { paddingVertical: space.xs },
  coin: { gap: space.s },
  coinHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  buys: { flexDirection: 'row', gap: space.s },
})
