# Contributing

Thank you for helping. For anything bigger than a small fix, open an issue
first, so we can agree on the approach before you spend time on it.

Testing the beta is the most useful contribution of all: install the APK from
[Releases](https://github.com/ptakkakh/tellslip/releases), follow
[docs/beta.md](docs/beta.md) and open a **Beta feedback** issue with what you saw,
including what went wrong.

## Setup

- Node.js: the version in `.nvmrc`, npm 11+.
- Rust: the version in `rust-toolchain.toml`, for the program.
- Android SDK with an emulator, for the app. [docs/development.md](docs/development.md)
  lists the emulators we test on and how to start them.

```bash
npm install            # at the root: the git hooks (lefthook)
npm run check          # copy lint and commit subjects
```

[docs/development.md](docs/development.md) explains the layout, the clusters
(devnet for practice and, for now, the beta) and what is easy to get wrong.

## Tests

Every change comes with tests, in every part of the repository. A pull request
without them is not merged. CI enforces three things:

| Check | Bar | Where it runs |
|---|---|---|
| Unit and integration tests | All pass | Every pull request |
| Coverage | 90% of lines, statements and functions, 85% of branches, per package | Every pull request (`vitest --coverage`) |
| Mutation testing | Stryker score at least 80% for TypeScript; no missed mutant in the program | Changed files on every pull request, everything nightly |

Thin entry points that only read the environment and start a loop (`main.ts`,
`cli.ts`) are left out of coverage and run instead in the localnet end-to-end
test. Anything else that a test cannot reach is a design problem: split it so
the logic can be tested.

In the app, unit tests cover the logic in `apps/mobile/src/tellslip`; the
screens are exercised by the Maestro flows in `apps/mobile/.maestro`.

The program runs as SBF bytecode inside LiteSVM, where line coverage cannot be
measured, so for it the bar is mutation testing: `cargo mutants` rebuilds the
program for each mutant and every one must be caught by a test.

Running the checks locally:

| What | Command |
|---|---|
| Coverage, all workspaces | `npm run test:coverage` (keeper localnet tests need `TELLSLIP_LOCALNET=http://localhost:8899` and `docker compose up -d localnet`) |
| Coverage, the app | `npm run test:coverage` in `apps/mobile` |
| Stryker, one package | `npx stryker run` in its folder |
| Stryker, keeper modules a validator reaches | `TELLSLIP_LOCALNET=http://localhost:8899 npx stryker run stryker.localnet.config.mjs` in `services/keeper` |
| cargo-mutants, the program | `docker compose run --rm anchor bash -c 'cargo install cargo-mutants --locked && CARGO=$PWD/programs/tellslip/mutants-cargo.sh cargo-mutants mutants'` |

## Before a pull request

Run the tests of every part you touched with coverage
(`npm run test:coverage`), and `npm run check` at the root.
Anything visible needs screenshots from the emulator, before and after:
[docs/qa.md](docs/qa.md) explains how, and [docs/design.md](docs/design.md) the
rules they are checked against.

## Commits

Subjects follow [Conventional Commits](https://www.conventionalcommits.org/):
`type(scope): what changed`, lowercase after the colon.

- Types: `feat`, `fix`, `perf`, `refactor`, `style`, `docs`, `test`,
  `build`, `ci`, `chore`, `revert`.
- Scopes are the part touched: `app`, `program`, `sdk`, `worker`, `keeper`,
  `shadow`, `site`, `docs`, `ci`, `release`, …

CI checks every subject in a pull request. Changes testers will notice also go
into `CHANGELOG.md`, in plain words: that section becomes the release notes.

## Rules that keep Tellslip trustworthy

- The program sells only the amount the owner armed, only after the watched
  wallets start dumping, and pays only the owner. A change that loosens any of
  the three needs an issue first.
- No API key, keystore or keypair in the repository or in the APK. The CoinGecko
  key lives only in the Worker.
- CoinGecko data is shown as facts with their time and source, never as a
  verdict, and never kept longer than 24 hours ([docs/coingecko.md](docs/coingecko.md)).
- Results are committed raw, in `data/`. A run that went badly is still data.

Security issues go to [SECURITY.md](SECURITY.md), not to public issues.
