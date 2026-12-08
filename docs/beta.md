# Beta

What testers do, what they need and how to tell us what happened. The beta
runs on Solana devnet with test funds and no real money.

## What you need

- An Android phone (a Seeker or any other). We test on Android 14 and 16.
- About five minutes.
- Optional: a wallet app set to devnet. Connected, it holds the test funds and
  the coin and signs the buy and the guard, the way it would on mainnet.
  Without one, the app makes its own devnet key and signs with it.

## Install

1. Open the latest release on
   [GitHub Releases](https://github.com/ptakkakh/tellslip/releases) and
   download `tellslip-<version>.apk`.
2. Optional, to check the file is the one CI built: compare its SHA-256 with
   `SHA256SUMS.txt` in the same release, or run
   `gh attestation verify tellslip-<version>.apk --repo ptakkakh/tellslip`.
3. Open the APK on the phone and allow the install when Android asks.

The app is not in a store yet, so Android asks once whether to trust the
browser or file manager you opened it with.

## What to try

1. **Buy.** On the first start, tap "Try it on devnet" (later, "Market" in the
   action bar). Tap "Get test funds", then "Buy with 1" on any coin. It is a
   plain swap in a Raydium pool on devnet; the coin lands in your tokens.
2. **Guard it.** Tap the coin ("Not guarded"). The app reads the pool's
   history and shows who it would watch: the creator, who got coins before
   trading opened, the large early buyers. Tap "Next", read "What you will see
   in your wallet", then "Arm". With a wallet connected, it asks you to sign
   the buy and the arm, and the proceeds land in it.
3. **Wait.** Do nothing. These coins' insiders are wallets the keeper runs;
   a few minutes after you arm (between one and five on the beta), they start
   selling on their own. The guard trips, the keeper sells your armed amount
   and the receipt opens by itself, or as a notification if the app is closed.
4. **The receipt.** Read it: what you got, what you would have got if you had
   held, and the seconds from the trigger to your sale.
5. **The lock screen.** Buy and arm again, lock the phone and wait. The receipt
   should show on the lock screen.
6. **Revoke all.** Always in reach, on the main screen and on every receipt.
   Tap it and check that the guards are gone.

## Tell us

Open a [Beta feedback](https://github.com/ptakkakh/tellslip/issues/new?template=beta-feedback.yml)
issue. Everything there is public: never paste a recovery phrase or a private
key. Screenshots and screen recordings help most, above all of the receipt
and of anything that confused you.

Short notes on X are welcome too; we copy them into an issue.

## With a Seeker

Seed Vault Wallet, Seeker Connect and the Genesis Token exist only on a real
Seeker, and we have none. If you have one, connect with Seeker Connect and
record the screen: the [manual test](manual-test.md#on-a-seeker-beta-testers)
lists what to look for. Your recording is the only way we see those screens
before the judges do.

## What is not in the beta

- Mainnet. Guards on real tokens come after the beta, once the program has
  been reviewed and its upgrade authority revoked.
- Fees. Tellslip charges nothing.
- A store listing. The APK comes from GitHub Releases only.

## What we keep

The [privacy page](../site/privacy/index.html) lists what leaves the phone.
On the devnet market that is a random install id, which counts test funds
(five a day), and the token and address of a guard sheet you open, which are
not stored.
