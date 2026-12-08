# Changelog

What changed in each version, newest first, in words for testers.

## Unreleased

Nothing released yet. The first beta, 0.1.0, is planned for 11 December 2026.

- The real flow on devnet, in place of the practice coin and its dump
  button. "Get test funds" on the devnet market, then buy a coin in a real
  Raydium pool. Tap any token you hold to guard it: who to watch comes from
  the pool's own history on chain (the creator, who got coins before trading
  opened, large early buyers), and a token the program would refuse says why.
  The market coins' insiders are wallets our keeper runs; a few minutes after
  you arm, they sell on their own, and the receipt opens by itself or arrives
  as a notification.
- A welcome on the first start: three pages you swipe through, each with a
  working piece of the app (a guard's bar filling, who holds a coin, a slip
  that prints), then the trust sentence and a way straight onto the devnet
  market or to connect a wallet.
- The bags list shows a line for what is armed, each guard with its days left,
  practice SOL paid out by a guard, and the receipts you have had.
- A screen for each guard: every watched wallet with its balance against the
  baseline, and how close each rule of the trigger is, read from chain every few
  seconds. "Revoke this guard" closes just that one.
- Settings: the wallet and the key on this phone, the cluster,
  notifications, the program on Solana Explorer, and how Tellslip works.
- Arming has a progress bar, the watched wallets on its sheet and a preview
  of the receipt before it asks about notifications.
- The receipt links to the sale on Solana Explorer.
- A new look: an espresso-brown screen, Archivo Expanded for titles and
  amounts, Atkinson Hyperlegible for everything you read, and apricot only for
  the mark and the one main button. The main screen opens with what is
  guarded as one big number, a sentence about the rule closest to setting it
  off, and a bar for the guard's 30 days; the main actions are four tiles,
  "Revoke all" in red among them. Arming opens on a first look at who holds
  the coin, and the guard is armed by holding the button for a moment, with a
  tick you can feel. The receipt is now a slip that prints out line by line
  and gets stamped, and every slip you have had sits in a pile under Slips.
  Buttons give under your finger, lists come in row by row and loading shapes
  stand where the content will be.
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
