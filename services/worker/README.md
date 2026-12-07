# Worker

The only server the app talks to: a Cloudflare Worker with two KV
namespaces. It holds every key, so the APK holds none.

| Route | What |
|---|---|
| `GET /v1/cg/<path>` | CoinGecko on-chain API, only the paths in `src/coingecko.ts`, network `solana`; cached in KV at most 5 minutes, always with `fetched_at` and the attribution line |
| `POST /v1/rpc/<cluster>` | JSON-RPC to `mainnet` or `devnet`, read methods and `sendTransaction` only |
| `GET /v1/auth/nonce`, `POST /v1/auth/verify` | Sign In With Solana; returns a 7-day session token and whether the wallet holds a Seeker Genesis Token |
| `POST`/`DELETE /v1/devices` | Links this install and its FCM token to the signed-in wallet |
| `POST /v1/practice/lease`, `/v1/practice/dump` | Practice on devnet: a practice coin for the connected wallet or the app's session key, then its insiders dump. Forwarded to the devnet keeper; 10 a day per install |
| `POST /v1/hooks/keeper` | Guard events from the keeper (HMAC-signed) pushed to the owner's devices |
| `POST /v1/hooks/helius` | "Token arrived" webhook: asks the wallet's devices whether to guard it |

Every app request carries `x-install-id` (a random UUID made on first start)
and is limited per install. A cron trigger every 10 minutes reads the
CoinGecko key's usage and pauses fresh calls under 5% of monthly credits.

## Run

```bash
cp .dev.vars.example .dev.vars   # fill in COINGECKO_API_KEY, SESSION_SECRET, RPC_MAINNET, RPC_DEVNET
npm run dev                       # http://localhost:8787
npm test
```

## Deploy

The beta Worker runs at <https://tellslip-worker.tellslip-worker.workers.dev>
(the `WORKER_URL` repository variable). Its KV namespaces exist and their ids
are in `wrangler.jsonc`; it has `COINGECKO_API_KEY`, `SESSION_SECRET`,
`RPC_MAINNET` and `RPC_DEVNET`. Practice answers "not available" until
`PRACTICE_URL` and `PRACTICE_SECRET` point at a hosted devnet keeper. From
scratch:

```bash
npx wrangler kv namespace create CACHE   # put both ids in wrangler.jsonc
npx wrangler kv namespace create STATE
npx wrangler secret put COINGECKO_API_KEY
npx wrangler secret put SESSION_SECRET     # 32+ random bytes
npx wrangler secret put RPC_MAINNET        # Helius URL with its key
npx wrangler secret put RPC_DEVNET         # Helius devnet URL with its key (see below)
npx wrangler secret put KEEPER_HOOK_SECRET # the same value in the keeper
npx wrangler secret put HELIUS_WEBHOOK_SECRET
npx wrangler secret put FCM_SERVICE_ACCOUNT  # Firebase service account JSON
npx wrangler secret put PRACTICE_URL       # the devnet keeper, e.g. https://tellslip-keeper-devnet.fly.dev
npx wrangler secret put PRACTICE_SECRET
npx wrangler deploy
```

## Devnet RPC

The public endpoint `https://api.devnet.solana.com` refuses every request
from a Worker: Cloudflare adds a `CF-Worker` header to a Worker's requests,
and the endpoint answers 403 to it. `wrangler dev` adds the header too. So
`RPC_DEVNET` must be a provider that accepts Worker traffic, such as a Helius
devnet URL with its key, kept as a secret like `RPC_MAINNET`.
