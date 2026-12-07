# Beta

What testers do, what they need and how to tell us what happened. The beta
runs on Solana devnet with practice coins and no real money.

## What you need

- An Android phone (a Seeker or any other). We test on Android 14 and 16.
- About five minutes.
- Optional: a wallet app set to devnet. Connected, it holds the practice coin
  and signs the guard, the way it would with a real coin. Without one, the
  practice makes its own devnet key inside the app.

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

1. **Practice.** On the first start, tap "Try a practice guard" (later, "Start
   practice" on the bags list), then "Get a practice coin". The app
   borrows a practice coin and shows who it would watch. Tap "Next", read
   "What you will see in your wallet", then "Arm". When you are ready, tap
   "Make the insiders sell": the guard trips and sells your practice tokens.
   With a wallet connected, the wallet asks you to sign the arm, and the
   proceeds land in it.
2. **The receipt.** Read it: what you got, what you would have got if you had
   held, and the seconds between their sale and yours, measured on chain.
3. **The lock screen.** Arm again, lock the phone and wait. The receipt
   should show on the lock screen.
4. **Revoke all.** Always in reach, on the main screen and in the practice.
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
For the practice that is a random install id and the practice coin you
borrowed, kept for an hour.
