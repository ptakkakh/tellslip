# QA

What has to pass before a pull request is merged and before a release is
tagged. Automated checks run in CI; the rest is the manual list in
[manual-test.md](manual-test.md).

## On every pull request

| Part | Check |
|---|---|
| Repository | Copy lint, commit subjects, gitleaks |
| Program | `cargo clippy -D warnings`, LiteSVM tests of the three promises, a short fuzz run |
| SDK, Worker, keeper | Typecheck, vitest (Miniflare for the Worker) |
| App | Typecheck, Expo prebuild, `assembleRelease` for arm64-v8a and x86_64 |

## Program tests that must exist

Each one is a test name in `programs/tellslip/tests`, and a failing one blocks
the release.

- A sale before the trip fails with `NotTripped`.
- A sale below the floor fails.
- Proceeds reach only the owner's token account; any other destination fails.
- The approval is exactly the armed amount, and moving more fails.
- A trip that does not hold for the required slots does not open the window.
- Arming fails for a pool off the allow list, with swaps disabled, under the
  minimum size, with less than 95% of LP burned, or for a mint with a mint
  or freeze authority or a Token-2022 extension outside the allow list.
- Arming fails over each beta limit.
- `close_guard` and `revoke_all` leave no approval behind; `expire` works only
  after 30 days, and an expired guard neither trips nor sells.
- A sale after the owner revoked the approval in their wallet fails.
- Only the upgrade authority can create the config.
- The keeper's window: only a keeper key can sell inside it; anyone can after.

## Nightly

`nightly-e2e.yml` installs the release APK on clean x86_64 emulators (API 34
without Google Play, API 36 with it), runs the Maestro flows with Fake Wallet
and keeps the recording as an artifact.

| Flow | Ends with |
|---|---|
| `market` | Test funds, a buy in a devnet pool, the sheet read from the pool's history, the primer and the system dialog; then, with no tap, the insiders sell and the "you are out" receipt opens. Signed with the app's own key |
| `wallet` | Fake Wallet connects and signs the buy and the arm; the proceeds are in the wallet; a second guard is revoked with the wallet's signature |
| `revoke` | A guard opened from the bags list and revoked there; nothing armed after |

On a development build, `launchApp` opens the dev launcher: tap the Metro
server first, or run the flows against a release APK as the nightly does.

## Before a release

- Everything above is green on the release commit.
- [manual-test.md](manual-test.md) done on both emulators, results noted in
  the release pull request.
- The APK unpacked and searched: no API keys, no keypairs, no `.env` contents.
- The APK is signed with the release keystore, not the debug one
  (`release-check.mjs`).
- Screenshots in the README match the build.
