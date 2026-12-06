/** The subset of Workers KV the Worker uses, so tests can pass a Map. */
export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  /** CoinGecko responses, each kept at most 24 hours (docs/coingecko.md). */
  CACHE: KV;
  /** Nonces, devices, rate counters, the CoinGecko credit governor. */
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
  /** The devnet keeper's practice endpoint and its shared secret. */
  PRACTICE_URL?: string;
  PRACTICE_SECRET?: string;
  /** Firebase service account JSON for FCM HTTP v1. Without it, no pushes. */
  FCM_SERVICE_ACCOUNT?: string;
}
