// Account reads over JSON-RPC. Every read names the cluster's RPC URL; there
// is no default cluster.
import {
  type Address,
  type Base64EncodedBytes,
  type Rpc,
  type SolanaRpcApi,
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  getBase58Decoder,
  getBase64Encoder,
} from '@solana/kit';
import {
  type Config,
  type Guard,
  type Watch,
  GUARD_DISCRIMINATOR,
  TELLSLIP_PROGRAM_ADDRESS,
  findConfigPda,
  getConfigDecoder,
  getGuardDecoder,
  getWatchDecoder,
} from '@tellslip/sdk';

import type { TokenAccountView } from './decide';

export type Account = { address: Address; owner: Address; data: Uint8Array; lamports: bigint };

const b64 = getBase64Encoder();
const toBytes = (d: readonly [string, string] | readonly [Base64EncodedBytes, 'base64']) => new Uint8Array(b64.encode(d[0]));

/** Retries rate-limited calls (HTTP 429) with backoff, up to 6 times. */
function retrying<T extends (...a: never[]) => Promise<unknown>>(transport: T): T {
  return (async (...args: Parameters<T>) => {
    for (let i = 0; ; i++) {
      try {
        return await transport(...args);
      } catch (e) {
        const status = (e as { context?: { statusCode?: number } }).context?.statusCode;
        if (status !== 429 || i >= 5) throw e;
        await new Promise((r) => setTimeout(r, 500 * 2 ** i));
      }
    }
  }) as T;
}

export class Chain {
  readonly rpc: Rpc<SolanaRpcApi>;
  constructor(readonly url: string, readonly program: Address = TELLSLIP_PROGRAM_ADDRESS) {
    this.rpc = createSolanaRpcFromTransport(retrying(createDefaultRpcTransport({ url })));
  }

  async slot(): Promise<bigint> {
    return this.rpc.getSlot({ commitment: 'confirmed' }).send();
  }

  /** Unix time of the current slot, as the program's clock sees it. */
  async now(slot: bigint): Promise<bigint> {
    const t = await this.rpc.getBlockTime(slot).send().catch(() => null);
    return t === null ? BigInt(Math.floor(Date.now() / 1000)) : BigInt(t);
  }

  async many(addresses: Address[]): Promise<Map<string, Account>> {
    const out = new Map<string, Account>();
    const unique = [...new Set(addresses)];
    for (let i = 0; i < unique.length; i += 100) {
      const chunk = unique.slice(i, i + 100);
      const res = await this.rpc.getMultipleAccounts(chunk, { encoding: 'base64', commitment: 'confirmed' }).send();
      res.value.forEach((a, j) => {
        if (a) out.set(chunk[j], { address: chunk[j], owner: a.owner, data: toBytes(a.data), lamports: a.lamports });
      });
    }
    return out;
  }

  async config(): Promise<Config> {
    const [pda] = await findConfigPda({ programAddress: this.program });
    const a = (await this.many([pda])).get(pda);
    if (!a) throw new Error(`No Tellslip config at ${pda} on ${this.url}`);
    return getConfigDecoder().decode(a.data);
  }

  async guards(): Promise<{ address: Address; guard: Guard }[]> {
    const res = await this.rpc
      .getProgramAccounts(this.program, {
        encoding: 'base64',
        commitment: 'confirmed',
        filters: [{ memcmp: { offset: 0n, bytes: getBase58Decoder().decode(GUARD_DISCRIMINATOR) as never, encoding: 'base58' } }],
      })
      .send();
    return res.map((r) => ({ address: r.pubkey, guard: getGuardDecoder().decode(toBytes(r.account.data)) }));
  }
}

export const decodeWatch = (data: Uint8Array): Watch => getWatchDecoder().decode(data);

/** SPL token account (also Token-2022's base layout); null if not one. */
export function tokenAccount(a: Account | undefined, mint?: Address): TokenAccountView | null {
  if (!a || a.data.length < 165 || a.data[108] === 0) return null;
  const d = a.data;
  if (mint && getBase58Decoder().decode(d.subarray(0, 32)) !== mint) return null;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const hasDelegate = v.getUint32(72, true) === 1;
  return {
    amount: v.getBigUint64(64, true),
    delegate: hasDelegate ? getBase58Decoder().decode(d.subarray(76, 108)) : null,
    delegatedAmount: v.getBigUint64(121, true),
  };
}

/** A watched account's balance as the program reads it: 0 unless it holds `mint`. */
export function watchedBalance(a: Account | undefined, mint: Address): bigint {
  return tokenAccount(a, mint)?.amount ?? 0n;
}
