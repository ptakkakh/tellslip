# Keeper

Sends the transactions guards need: `observe`, `trip`, `sell` and `expire`.
It holds no tokens and signs only as fee payer and, inside the keeper window,
as the seller the program names in its config. If it stops, anyone can send
the sale once the window has passed; the program checks the same three
promises either way ([docs/program.md](../../docs/program.md)).

## Each tick

1. Reads the config, every guard, their pools, watches, watched token accounts
   and the owners' token accounts, in batches of 100.
2. Decides per guard with the program's own math from `@tellslip/sdk`
   (`src/decide.ts`):

| Guard | Sends |
|---|---|
| Condition starts holding | `trip` (starts the hold) |
| Held for `hold_slots` | `trip` (trips the guard) |
| Condition stopped | `trip` (back to armed) |
| Tripped, fewer than 3 checkpoints since | `observe` |
| Tripped, the pool pays less than the floor now | `observe`; the average catches up |
| Tripped, the pool pays at least the floor | `sell` with the pool program's accounts |
| Past 30 days | `expire` |

3. Reports `tripped`, `sold` and `failed` to the Worker's keeper hook, signed
   with HMAC-SHA256 of the body, and the Worker pushes them to the owner.

A sale is confirmed by the next tick finding the guard closed. One that has
not landed after a minute is decided again.

## Practice and the canary (devnet)

With `PRACTICE_COINS_DIR` (or `PRACTICE_COINS`, the same coin files as one
JSON array, for hosts without a coins folder) and `PRACTICE_SECRET` set, the devnet keeper also
answers `POST /practice/lease` and `POST /practice/dump` for the Worker. A
lease tops the coin's insiders back up, buys its pool back to the opening
price, gives the owner (the app's session key or the connected wallet) 100,000 tokens and enough SOL for the arm, and
returns what the app needs to arm. Coins are reused because a new CPMM pool
costs 0.15 SOL on devnet. With `CANARY_EVERY_MS` it runs a whole practice
guard on itself on that schedule and shows the result on `/status`. Both
refuse to start on mainnet.

## The shadow log recorder

`src/shadow` carries out [the frozen protocol](../../docs/shadow-log-protocol.md).
`node dist/shadow.mjs record` (mainnet `RPC_URL`, `CG_PROXY_URL` pointing at the
Worker's `/v1/cg`, `SHADOW_DIR`) finds new pools every 5 minutes, builds each
default watch list 15 minutes after the first trade from chain data, and writes
a sample of every watched account and reserve every 10 seconds. It sends no
transaction. `node dist/shadow.mjs summarize` replays the rule over the samples
and writes `trials.csv`, `summary.json` and `summary.md` to `OUT_DIR`. CoinGecko
responses are not stored, only the hash of each top-holders answer.

## Run

```bash
cp .env.example .env              # CLUSTER, RPC_URL, key path
npm run dev                        # build and run with .env
npm test
docker compose up -d keeper        # from the repository root; mounts .keys/keeper.json
```

## End to end on localnet

```bash
docker compose run --rm anchor programs/tellslip/test.sh   # builds target/deploy/tellslip.so
docker compose up -d localnet                               # the program and Raydium CPMM from devnet
npm run e2e                                                 # from services/keeper
```

The run creates the config, a practice coin with a CPMM pool and its LP
burned, arms a guard for a fresh owner, has the two insiders sell 90%, and
lets this keeper trip the guard and sell. It fails unless the owner ends with
no tokens and the proceeds in their own account. The same tool makes practice
coins on devnet (`src/cli.ts`); it refuses mainnet.

`GET /health` answers 200 while ticks are fresh; `GET /status` shows the last
tick. Deploy to Fly.io with `fly.toml` here, in two regions on mainnet.

The devnet keeper runs at `https://tellslip-keeper-devnet.fly.dev`, built on
Fly's remote builder from the repository root:

```sh
fly deploy --config services/keeper/fly.toml --dockerfile services/keeper/Dockerfile --remote-only
```

Its secrets (`KEEPER_KEYPAIR`, `PRACTICE_PAYER`, `RPC_URL`, `PRACTICE_SECRET`,
`PRACTICE_COINS`, `CANARY_EVERY_MS`) are imported with `fly secrets import`
from local files and never printed. The practice payer is a key of its own:
it holds the coins' stock and mints the practice quote, and is neither the
upgrade authority nor the config admin, so the host never holds either.
