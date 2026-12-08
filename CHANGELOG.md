# Changelog

What changed in each version, newest first, in words for testers.

## Unreleased

Nothing released yet. The first beta, 0.1.0, is planned for 11 December 2026.

- A welcome on the first start: what a guard does in three steps, the trust
  sentence, and a way straight into practice or to connect a wallet.
- The bags list shows a line for what is armed, each guard with its days left,
  practice SOL paid out by a guard, and the receipts you have had.
- A screen for each guard: every watched wallet with its balance against the
  baseline, and how close each rule of the trigger is, read from chain every few
  seconds. "Revoke this guard" closes just that one.
- Settings: the wallet and the practice key on this phone, the cluster,
  notifications, the program on Solana Explorer, and how Tellslip works.
- The practice has a progress bar, the watched wallets on its sheet, a preview
  of the receipt before it asks about notifications, and says what happens when
  you make the insiders sell.
- The receipt links to the sale on Solana Explorer.
- A new look: a near-black screen with one orange accent and Inter
  throughout. The main screen opens with what is guarded now, the wallets
  watched and when the guard ends, then your tokens with their icons on a dark
  sheet; "Revoke all" sits in the action bar. A dark island at the top holds
  the mark, the name, Devnet and settings. The welcome and each guard open
  on the same orange block, and steps are numbered 01, 02, 03. The receipt is
  a printed slip whose amount counts up. Buttons give under your finger, lists
  come in row by row and loading rows show their shape.
- Errors show as a short note at the top of the screen in plain words, such as
  "The practice desk did not answer. Try again in a moment.", in place of the
  system alert box. Revoking says when the approval is gone.
- The practice desk is tried again for a few seconds while the hosted keeper
  starts, and a lease that failed no longer counts against the day.
- The Worker counts its per-minute limits with Cloudflare's rate limiter
  instead of a KV write per request, which used up the free daily writes and
  stopped the app reading the chain.
- A screen with every receipt this phone has shown.
- The practice desk runs on a hosted devnet keeper, so practice works without
  anything running on your computer.

- Practice with your own wallet: when a wallet set to devnet is connected, the
  practice coin goes to it, the wallet signs the arm and "Revoke all", and the
  proceeds land in it.
- Your bags and guards are read from devnet, where the beta runs, and refresh
  when you come back to the list.
- The receipt shows the seconds between the insiders' sale and yours on devnet
  too.
- A wallet that switched accounts gets a clear message instead of a failed
  transaction.
- A coin whose creator can still mint more cannot be guarded: new supply could
  be sold from a wallet nobody watches without any watched balance falling.
  Practice coins are minted once and their mint authority revoked.
- Notifications without a push service: the armed guard shows with "Revoke
  all", the hold counts down while the watched wallets sell, and the receipt
  shows on the lock screen. After the first arm the app asks once whether to
  allow them.
- Haptics: a confirm when a guard is armed, two strong taps when a receipt
  arrives, a reject when a transaction is refused.
- A coin whose insiders could halve the price in one sale cannot be guarded:
  a sale that size moves the price before any guard reacts. The sheet shows
  how far one sale by the insiders would move the price.
- The site has a status page: the latest hourly check of the Worker, the
  keeper and the devnet canary, from the public uptime log.
