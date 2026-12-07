# Security

Tellslip holds an approval to sell tokens from people's wallets, so a flaw in it
can cost someone their funds. Please report one privately.

## Reporting

Use [Report a vulnerability](https://github.com/ptakkakh/tellslip/security/advisories/new)
on GitHub. Say what you found, how to reproduce it and which version or program
ID you used. Never include a recovery phrase or a private key.

You will get an answer within a few days. A fix is released before the details
are made public, and you are credited unless you prefer not to be.

## In scope

- The program selling before the trigger, below the price floor, more than the
  armed amount, or paying anyone but the owner.
- A way for a creator or early buyer to set off guards on purpose and buy the
  tokens back cheaply, beyond what [docs/program.md](docs/program.md) describes.
- A guard that cannot be revoked, or an approval left behind after "Revoke all".
- The Worker or the keeper being made to watch the wrong wallets, sign for
  someone else, or spend the sponsor's funds without limit.
- An API key, keystore or keypair reachable from the APK or the repository.
- The app showing a wallet screen, a token or a receipt that does not match what
  is signed or what happened on chain.

## How it is built to be safe

- **Exact approval.** Arming approves the exact amount, for 30 days. The
  approval is visible in the wallet and "Revoke all" removes every one at once.
- **Rules on chain.** The trigger, the price floor and the payout account are
  checked by the program, not by our servers. A sale that breaks them fails.
- **Payout to the owner only.** Proceeds go to the owner's token account in the
  same transaction. The keeper never holds tokens.
- **Limits during the beta.** A cap per guard and on the total armed, set in
  the program's config.
- **Verified build.** The program on devnet is built in the pinned
  `solana-verifiable-build` image, and anyone can rebuild it and compare the
  hash with `docker compose run --rm verify devnet`
  ([program.md](docs/program.md#release-order)).
- **Keys stay out of the app.** CoinGecko, RPC and push keys live only in the
  Worker's secrets.

## Supported versions

Only the latest release and the program ID listed in the README get security fixes.
