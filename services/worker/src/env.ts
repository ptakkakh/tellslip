/** The subset of Workers KV the Worker uses, so tests can pass a Map. */
export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Cloudflare's rate limiting binding: counts at the edge, with no KV write. */
export interface RateLimit {
  limit(o: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** CoinGecko responses, each kept at most 24 hours (docs/coingecko.md). */
  CACHE: KV;
  /** Nonces, devices, practice leases, the CoinGecko credit governor; rate counters only without the rate limit bindings. */
  STATE: KV;
  CG_BASE: string;
  COINGECKO_API_KEY: string;
  SESSION_SECRET: string;
  /** Domain the app signs in to (SIWS `domain`). */
  SIWS_DOMAIN: string;
  RPC_MAINNET: string;
  RPC_DEVNET: string;
  HELIUS_WEBHOOK_SECRET?: string;
  KEEPER_HOOK_SECRET?: string;
  /** The devnet keeper (practice, the guard sheet, the market) and its shared secret. */
  PRACTICE_URL?: string;
  PRACTICE_SECRET?: string;
  /**
   * Per-minute limiters, one per bucket, sized in wrangler.jsonc like the
   * numbers in src/index.ts. Without one (local runs), KV counts instead.
   */
  RATE_CG?: RateLimit;
  RATE_RPC?: RateLimit;
  RATE_AUTH?: RateLimit;
  RATE_PRACTICE?: RateLimit;
  RATE_SHEET?: RateLimit;
  /** Firebase service account JSON for FCM HTTP v1. Without it, no pushes. */
  FCM_SERVICE_ACCOUNT?: string;
}
