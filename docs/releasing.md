# Releasing

How a version reaches testers: the program first, then the services, then
the APK. Each step names what it needs from the owner.

## Once

- **Upload key.** Make it outside the repository and keep a backup; losing it
  means a new app identity.

  ```bash
  keytool -genkeypair -v -keystore tellslip-upload.keystore -alias tellslip \
    -keyalg RSA -keysize 4096 -validity 10000
  base64 -w0 tellslip-upload.keystore    # value of TELLSLIP_KEYSTORE_BASE64
  ```

- **GitHub secrets:** `TELLSLIP_KEYSTORE_BASE64`, `TELLSLIP_KEYSTORE_PASSWORD`,
  `TELLSLIP_KEY_ALIAS`, `TELLSLIP_KEY_PASSWORD`.
- **GitHub variables** (public addresses): `WORKER_URL` and `KEEPER_DEVNET_URL`
  (practice and canary). `KEEPER_URL` and `MAINNET_GUARDS` stay unset while the
  beta is devnet only.

## The program

1. `docker compose run --rm anchor programs/tellslip/test.sh`: every test and
   clippy pass.
2. Deploy to devnet with the upgrade authority in `.keys/devnet-deployer.json`,
   then `node services/keeper/dist/cli.mjs config --rpc <devnet>` creates the
   practice config, and `coin` makes each practice coin (0.15 SOL each).
3. Mainnet comes later, in the order of
   [program.md](program.md#release-order): verified build, deploy, remote
   verification, `security.txt`, then the upgrade authority is revoked. The
   beta is devnet only for now.

## The services

- Worker: `npx wrangler deploy` from `services/worker` ([README](../services/worker/README.md)).
- Keeper: `fly deploy` with `services/keeper/fly.toml`, the devnet app with
  `PRACTICE_*`, `MARKET_COINS` (from `cli.mjs market`, one per coin) and
  `CANARY_EVERY_MS` set.

## The APK

1. Move the `Unreleased` notes in `CHANGELOG.md` under `## 0.1.0`.
2. Set the version in `apps/mobile/package.json`, `apps/mobile/app.json`
   (`expo.version`, and raise `android.versionCode`) and `Cargo.toml`.
3. Tag and push: `git tag v0.1.0 && git push origin v0.1.0`.
4. `release.yml` checks the versions, builds the signed APK for arm64-v8a and
   x86_64, fails if it is debug-signed, writes `SHA256SUMS.txt`, attests the
   build and opens a draft release. Install the draft's APK on a clean
   emulator ([manual-test.md](manual-test.md)) before publishing it.
