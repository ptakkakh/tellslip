# Development

How the repository fits together, how to run each part, and the few things
that are easy to get wrong.

## Layout

| Path | What it is |
|---|---|
| `apps/mobile` | The Android app: Expo and React Native, started from the official `expo-kit-wallet` template (`git show scaffold` is the untouched template) |
| `programs/tellslip` | The Solana program (Anchor). Its rules: [program.md](program.md) |
| `packages/sdk` | TypeScript client: accounts, addresses, transaction builders, the floor math |
| `services/worker` | Cloudflare Worker: CoinGecko proxy, Sign in with Solana, the devnet market and guard sheet (forwarded to the keeper), push relay |
| `services/keeper` | Watches guarded pools, sends trips and sales, builds guard sheets from chain history, runs the devnet market, the canary and the shadow log |
| `site` | Terms, privacy, status and `/.well-known/assetlinks.json` |
| `data` | Raw results: `d1/` checks, `shadow-log/`, `canary/` |
| `assets/brand` | Icons, wordmark, banner ([design.md](design.md)) |

## Clusters

| Where | Cluster | Why |
|---|---|---|
| Devnet market | devnet | Free for testers and judges: the keeper's faucet sends test funds and SOL for fees; the coins' insiders are keeper wallets that sell on their own |
| Beta guards | devnet, for now | The beta is devnet only; mainnet comes after review, with the beta limits in `Config` |
| Data shown in the app | mainnet, read only | CoinGecko on-chain data exists only for mainnet |

Pass the cluster explicitly in every call. A wallet on one cluster and the app
on another is the most common silent failure.

Until the beta gate, everything that sends a transaction runs on localnet or
devnet only. Mainnet is read for CoinGecko data and nothing else.

### The devnet keeper on this computer

The Fly trial stops a machine five minutes after it starts. Until the keeper
has a paid machine, it can run here instead, free, behind a Cloudflare quick
tunnel:

```powershell
powershell -ExecutionPolicy Bypass -File services/keeper/local-devnet.ps1
```

The script builds the keeper, opens the tunnel, sets the Worker's
`PRACTICE_URL` secret to the tunnel's address and runs the keeper on devnet
with the market. It needs `services/keeper/.env` (keys and RPC), `cloudflared`
and a logged-in `wrangler`. Guards sell and the market's insiders dump only
while the window is open and the computer is awake; each start gets a new
address, and the first calls after it may be refused for a few seconds.

## Containers

Everything except the app and the emulator runs in Docker (`compose.yaml`), so
the toolchain is the same on every machine and in CI.

| Service | What it runs |
|---|---|
| `anchor` | Anchor 1.2.2 and Solana CLI 4.1.2 from the official image: build, test, deploy |
| `localnet` | `solana-test-validator` on port 8899 |
| `android` | JDK 21, Node 22, Android SDK 37 and NDK 27.1: builds the APK into `apps/mobile/dist/` |

```bash
docker compose run --rm anchor programs/tellslip/test.sh   # build, test, clippy
docker compose up -d localnet
docker compose run --rm android            # debug APK, x86_64
adb install -r apps/mobile/dist/app-debug.apk
```

The `android` service copies `apps/mobile` into its own volume with Linux
`node_modules`, so a build never writes into the checkout. The debug APK loads
JavaScript from Metro on the host (`npm run dev` in `apps/mobile`).

The emulator reaches the host as `10.0.2.2`, so the app's localnet URL is
`http://10.0.2.2:8899`.

## Emulators

There is no official Seeker emulator. We test on Android emulators with a test
wallet; Seed Vault Wallet, the Seeker Genesis Token and Seeker Connect's
certified wallet exist only on a real Seeker and are checked by beta testers
([manual-test.md](manual-test.md)).

| AVD | Image | Why |
|---|---|---|
| `tellslip-34-aosp` | Android 14, AOSP x86_64, no Google Play | What a judge most likely installs on: no Firebase, local notifications only |
| `tellslip-36-play` | Android 16, Google Play x86_64 | Push through FCM, newest API |

Both use a 1080x2400 screen. Install exactly one MWA test wallet:

```bash
npx solana-mobile device install fakewallet
```

## Checks

`npm run check` at the root runs the copy lint and the commit subjects. Each
part adds its own tests; CI runs all of them on every pull request
(`.github/workflows/ci.yml`).

## Things that are easy to get wrong

- **Stale program builds.** The Docker VM clock can run minutes ahead of
  Windows, so cargo takes a file you just edited for older than its last build
  and runs the old tests. `programs/tellslip/test.sh` always rebuilds the crate.
- **Native wSOL.** A wSOL token account without `is_native` and the lamports
  behind its balance breaks any program that moves SOL; tests build them with
  `put_wsol`.

- **Long paths on Windows.** The native C++ build of React Native 0.88 writes
  object files with paths over 260 characters, and the Android NDK's ninja
  refuses them. Build the APK in the `android` container, not on the host.
- **Debug builds.** Expo's prebuild signs release with the debug keystore, and
  the dApp Store refuses that. Release builds take the keystore from CI secrets.
- **One ABI.** An APK with only arm64 does not install on x86_64 emulators.
  Releases carry arm64-v8a and x86_64.
- **Minification.** R8 can strip the Mobile Wallet Adapter classes in release
  only. Keep rules for `com.solana.mobilewalletadapter` and `com.solanamobile`.
- **Package id.** The template's `com.anonymous.*` id collides with other
  hackathon APKs on the same device.
- **Firebase without Play.** Initialising FCM on an image without Google Play
  crashes at start. Check for Play services first.
- **Devnet airdrops.** Public devnet RPC answers 410 to airdrop requests. The
  faucet never asks for one.
- **Background limits.** From Android 14 a cached app is frozen about 10 s after
  it leaves the screen. Every sale window runs in a short
  foreground service.
