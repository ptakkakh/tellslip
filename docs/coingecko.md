# CoinGecko data

CoinGecko decides whom a guard watches and supplies the facts on the receipt.
It never prices or triggers a sale: the program does that from the pool's own
reserves. This page lists what is used, how long it is kept and how it is shown.

## Endpoints

All calls go through the Worker (`services/worker`), which holds the key and
allows only these paths. The app never sees the key.

| Feature | Endpoint (on-chain API, network `solana`) | Refresh |
|---|---|---|
| Creator of a token | token info: `developer_address`, `developer_holding_percentage`, mint and freeze authority, `is_honeypot` | when a guard is armed |
| Who holds it and at what cost | `top_holders` (up to 40 wallets; Beta, fields may be null) | when a guard is armed, and at the 30-day extension |
| Wallets that received the token from the creator | wallet transfers | when a guard is armed |
| A wallet's tokens (the bag list) | wallet balances | when the app opens, cached briefly |
| New pools, read only | pools megafilter, newest first, minimum reserve | when the list is opened |
| Price in the bag list | token price | cached briefly |

Every watched wallet carries its source on the receipt: "per CoinGecko top
holders, 14:01" or "per chain / launchpad" when CoinGecko has no data yet.
Young tokens often have no holder data in the first minutes; the guard sheet
says so instead of guessing.

## Rules from the API terms

- Cache at most 24 hours (terms §6.1.1). The Worker's KV entries expire within
  that, and every screen shows the time of the data.
- No storing of responses or publishing data derived from them (§6.2), no
  redistribution (§4.1.6). The Worker is not an open API: it serves only the app,
  with a limit per install.
- The public shadow-log CSV holds on-chain facts only (slots, balances, vault
  ratios) and a flag "wallet chosen from top holders". Raw responses appear at
  most as a hash.
- Trading on the data is at the user's own risk (§12.1); the app says the rule is
  the user's and the program carries it out.

## Attribution

- "Data by CoinGecko API" under every block of prices or wallets, and "On-chain
  data provided by GeckoTerminal" under pools and holders, linked with UTM.
- In notifications and on the lock screen: "Data: CoinGecko API, 14:01".
- The CoinGecko logo never stands next to a buy button.

## Neutrality

"Per CoinGecko" only ever stands before a fact. The receipt ends with: your
rule, carried out by a Solana program. These words never appear:

"safe", "verified", "CoinGecko warns", "CoinGecko sold". <!-- copy-lint-ignore -->
