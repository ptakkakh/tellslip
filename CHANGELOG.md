# Changelog

What changed in each version, newest first, in words for testers.

## Unreleased

Nothing released yet. The first beta, 0.1.0, is planned for 11 December 2026.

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
