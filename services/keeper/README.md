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

## Run

```bash
cp .env.example .env              # CLUSTER, RPC_URL, key path
npm run dev                        # build and run with .env
npm test
docker compose up -d keeper        # from the repository root; mounts .keys/keeper.json
```

`GET /health` answers 200 while ticks are fresh; `GET /status` shows the last
tick. Deploy to Fly.io with `fly.toml` here, in two regions on mainnet.
