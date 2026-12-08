# For judges

How to check what Tellslip does in about five minutes, and what it does not
do. Everything below runs on Solana devnet; mainnet comes after the beta.

## See it sell

1. Install the APK from [GitHub Releases](https://github.com/ptakkakh/tellslip/releases)
   on any Android phone or emulator (API 34 or later). No wallet is needed; a
   wallet set to devnet is optional and then signs the guard itself.
2. On the welcome screen tap "Try it on devnet", then "Get test funds" and
   "Buy with 1" on any coin: a plain swap in a Raydium CPMM pool on devnet.
3. Back on your tokens, tap the coin. The sheet lists who it would watch, read
   from the pool's own history on chain. Tap "Next", "Arm".
4. Wait, without touching anything. The coin's insiders are wallets our keeper
   runs, since nobody else trades on devnet; one to five minutes after the arm
   they start selling on their own. The program waits out its hold (10 slots on
   devnet, a few seconds) and the keeper sells your armed amount. The receipt
   opens by itself: what you got, what holding would give now, and the seconds
   from the trigger to the sale. Lock the phone after arming to see it arrive
   on the lock screen.

The [beta guide](beta.md) has the same steps with more detail.

## Check it on chain

| What | Where |
|---|---|
| The program | [`3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x`](https://solscan.io/account/3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x?cluster=devnet) on devnet |
| A practice sale, signed by the keeper, paid to the owner's account | [`7PG5…eAGB`](https://solscan.io/tx/7PG5EmDEH5EwFPmkubnGQJkHWWxWbh3TT5oHZ2E7wyjK9TQ5b1mvAT5ECmZnVVM8iWYikxEgBsR3sXcEd3WeAGB?cluster=devnet), 7 December 2026: floor 0.0884, expected 0.0938, paid 0.0936 practice SOL |
| The build | The program on devnet hashes to `5ca0460c…8cb1e2`; `docker compose run --rm verify devnet` rebuilds it in the pinned image and compares ([program.md](program.md#release-order)) |
| The rules the program enforces | [program.md](program.md) |
| The tests that hold it to them | `programs/tellslip/tests`, run in CI against the Raydium CPMM and PumpSwap programs as deployed on devnet |

## What it does not do

- **It does not beat the first sale.** A creator who sells everything in one
  transaction moves the price before anyone can react, and Solana has no
  public mempool to see it coming. Tellslip sells after the trigger holds, so
  it protects against what usually follows: the other insiders, the bundled
  wallets and the early buyers selling over the next seconds and minutes. The
  receipt shows what holding would have given, so this is visible every time.
  Where the insiders alone could halve the price in one sale, the program
  refuses to arm, and the sheet shows that number before the wallet opens.
- **It refuses the rugs it cannot watch.** Arming fails when less than 95% of
  the pool's LP is burned, when the mint can still mint or freeze, or when a
  Token-2022 extension could block or skim the sale.
- **It is not proven on mainnet yet.** Whether the trigger pays off on real
  tokens is measured by a [pre-registered shadow log](shadow-log-protocol.md),
  with a rule written down in advance for when to change or drop it.

## Built without a Seeker

The app was built and tested on Android emulators. Seed Vault Wallet, Seeker
Connect and the Seeker Genesis Token only exist on a real Seeker; beta testers
with one record those screens ([manual test](manual-test.md#on-a-seeker-beta-testers)).
