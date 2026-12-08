<p align="center"><img src="docs/images/icon.png" width="96" alt="Tellslip icon"></p>

<h1 align="center">Tellslip</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.pl.md">Polski</a></p>

<p align="center"><b>Sells the token amount you armed once the wallets you watch start dumping it, and shows the receipt on your lock screen.</b></p>

<p align="center">
  <a href="https://github.com/ptakkakh/tellslip/releases">Download the APK</a> ·
  <a href="docs/beta.md">Beta guide</a> ·
  <a href="docs/program.md">The program's rules</a> ·
  <a href="SECURITY.md">Security</a>
</p>

Tellslip is an Android app with a Solana program. You buy a token anywhere.
Tellslip shows who it would watch for that token: the creator and insiders,
the large early buyers, the pool's liquidity. You arm a guard with one
approval in your wallet. When those wallets start selling, the program sells
the amount you armed, at no less than 94% of the fair price, and pays only
your own account.

The beta runs on Solana devnet with test funds and no real money. You buy a
coin in a real devnet pool and arm a guard on it; its insiders, wallets the
keeper runs, start selling on their own a few minutes later, and the guard gets
you out. A wallet set to devnet is optional: connected, it holds the coin and
signs the buy and the guard; without one, the app signs with a devnet key of
its own.

<p align="center"><img src="docs/images/demo.webp" width="300" alt="Practice on devnet: arm a guard, make the insiders sell, the guard sells and shows the receipt"></p>

| Who we would watch | What your wallet will show | The hold | The receipt, phone locked |
|---|---|---|---|
| <img src="docs/images/sheet.png" width="180" alt="Who we would watch: insiders, early buyers, the floor, and how far one sale by the insiders would move the price"> | <img src="docs/images/consent.png" width="180" alt="Can and cannot, before the wallet's approval"> | <img src="docs/images/countdown.png" width="180" alt="The wallets you watch started selling; sells in 3 s"> | <img src="docs/images/lock-screen.png" width="180" alt="You are out, on the lock screen"> |

Recorded on an Android emulator with a practice coin on devnet; waits in the
animation are shortened.

## How it works

| Step | What happens | Where |
|---|---|---|
| Arm | Your wallet approves the exact amount to a guard account, nothing more | Your wallet, then the program (`arm`) |
| Watch | A keeper reads the watched wallets and the pool every 2 seconds | `services/keeper` |
| Trip | Insiders down 25%, two early buyers out, or liquidity down 20%, held for a set number of slots | The program (`trip`), checked on chain |
| Sell | The guard sells the armed amount into the pool, with a floor of 94% of the averaged fair price | The program (`sell`): proceeds go only to your account |
| Receipt | What you got, what holding would have given, and the seconds between their sale and yours | The app, on the lock screen |
| Revoke all | Closes every guard and removes every approval in one transaction | Always on screen |

The three promises the program keeps, and the tests that hold it to them, are
in [docs/program.md](docs/program.md): it moves only the amount you armed, only
after the trigger, and only to you.

## What it is built with

| Part | Stack |
|---|---|
| App | Expo and React Native, Mobile Wallet Adapter |
| Program | Anchor 1.2, tested in LiteSVM against the real Raydium CPMM and PumpSwap programs |
| Data | CoinGecko and GeckoTerminal on-chain data, through a Cloudflare Worker that holds the key |
| Keeper | Node 22 on Fly.io |

Every part is tested; coverage and mutation testing run in CI
([CONTRIBUTING.md](CONTRIBUTING.md#tests)).

## Run it

[docs/development.md](docs/development.md) covers the emulators, the local
validator and each service. In short:

```
docker compose run --rm anchor programs/tellslip/test.sh
docker compose up -d localnet
npm ci && npm test
```

## Built since 1 December

All code here was written for this hackathon, from 6 December 2026. The app
started from the official `expo-kit-wallet` template (`git show scaffold`).
Coding agents helped write it; every change was reviewed and tested.

## License

[MIT](LICENSE). Not investment advice. Token data from CoinGecko and
GeckoTerminal, shown with its time.
