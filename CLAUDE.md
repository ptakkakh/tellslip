# CLAUDE.md

Instructions for coding agents working in this repository. `AGENTS.md` points
here. The project's docs are the source of truth; this file points at them and
adds the working rules.

Tellslip is an Android app (Expo + React Native) with a Solana program (Anchor)
that sells a token amount the owner armed once the wallets they watch start
dumping, and shows a receipt on the lock screen. A Cloudflare Worker proxies
CoinGecko and a keeper service sends the sale transactions.

## Read first

| Doc | What's in it |
|---|---|
| [docs/development.md](docs/development.md) | Layout, emulators, clusters, checks, what is easy to get wrong |
| [docs/program.md](docs/program.md) | What the program allows: trigger, floor, payout, limits. Read before touching `programs/` |
| [docs/coingecko.md](docs/coingecko.md) | Which endpoints, caching, attribution, neutrality. Read before touching data or copy |
| [docs/design.md](docs/design.md) | Colour, type, layout, motion and copy rules. Read before any UI change |
| [docs/qa.md](docs/qa.md) | The evidence a change needs, screenshots from the emulator |
| [docs/shadow-log-protocol.md](docs/shadow-log-protocol.md) | The pre-registered rule and how results are recorded |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Commits, the rules that keep Tellslip trustworthy |
| [SECURITY.md](SECURITY.md) | What is in scope, how it is built to be safe |

## Skills and MCP

Skills live in `.claude/skills/` (real folders, so they work on Windows) and
`.agents/skills/` links to them for other agents. `skills-lock.json` records the
source and commit of each.

| Skill | Use it for |
|---|---|
| `solana-mobile`, `solana-mobile-wallet` | Mobile Wallet Adapter, the Expo app, Fake Wallet |
| `seeker-connect`, `seeker-genesis-token`, `seeker-domains` | Seeker-only paths: Connect button, SGT check, `.skr` names |
| `solana-mobile-publishing` | Release APK signing and the dApp Store |
| `solana-dev` | Anchor 1.x, Solana Kit, testing, security |
| `coingecko` | CoinGecko and GeckoTerminal endpoints, plans, limits |

`.mcp.json` adds the keyless CoinGecko MCP server (live data, shared limits)
and the CoinGecko docs server. Check an endpoint against the docs server before
adding it to the Worker's allow list. The keyed server
(`https://mcp.pro-api.coingecko.com/mcp`) is added per person with
`claude mcp add --transport http --scope local`, and the key is entered through
`/mcp`, never in a file.

## Working rules

- **Commits**: Conventional Commits subjects (`type(scope): what`). Commit or
  push only when asked.
- **The working tree often holds uncommitted work.** Never commit files you did
  not change without asking; never stash, reset or check out over them.
- **Formatting**: never run Prettier or `cargo fmt` on whole files. Match the
  file by hand.
- **Secrets**: no API key, keystore, keypair or recovery phrase in code, tests,
  fixtures or `EXPO_PUBLIC_*` variables. The app talks only to the Worker.
- **Tests are a repository rule**: every change adds or updates tests, in
  every part. Coverage stays at 90% (lines, statements, functions) and 85%
  (branches) per package, and mutation testing (Stryker, cargo-mutants) must
  pass; CI enforces both ([CONTRIBUTING.md](CONTRIBUTING.md#tests)). Never
  lower a threshold or widen an exclusion to make a check pass.
- **Program rules**: the three promises in `docs/program.md` (only the armed
  amount, only after the trigger, only to the owner) are tested in
  `programs/tellslip/tests`. A change that touches them adds a test first.
- **CoinGecko**: facts with their time and source, never a verdict; cache at most
  24 hours; attribution on every surface that shows the data.
- **Verifying UI**: screenshots from the emulator (`docs/qa.md`). Never take
  screenshots of the user's desktop.
- **Clusters**: devnet only for now, practice and beta alike; mainnet later.
  Pass the cluster explicitly in every call; never default silently.
- **Copy**: public text passes `node .github/scripts/copy-lint.mjs`.

Personal preferences (language, tone) go in `CLAUDE.local.md`, which git
ignores.
