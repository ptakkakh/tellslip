// The canary: a full practice guard on devnet every few minutes. Lease, arm
// with a fresh session key, dump, and wait for this keeper's sale. Its last
// result is on /status, which the hourly uptime check records.
import { type Address } from '@solana/kit';
import { TOKEN_PROGRAM, armInstruction, findGuardPda } from '@tellslip/sdk';

import { type Chain, decodeWatch, tokenAccount } from './chain';
import type { Practice } from './lease';
import { confirm, newWallet } from './practice';

export type CanaryResult = {
  at: string;
  ok: boolean;
  seconds: number;
  owner?: Address;
  mint?: Address;
  armSignature?: string;
  proceeds?: string;
  error?: string;
};

export async function canary(chain: Chain, practice: Practice, timeoutMs = 120_000): Promise<CanaryResult> {
  const started = Date.now();
  const at = new Date().toISOString();
  try {
    const { signer: owner } = await newWallet();
    const lease = await practice.lease(owner.address);
    const watch = decodeWatch((await chain.many([lease.watch])).get(lease.watch)!.data);
    const arm = await armInstruction({
      owner,
      watchAddress: lease.watch,
      watch,
      lpMint: lease.lpMint,
      ownerTokenAccount: lease.ownerTokenAccount,
      amount: BigInt(lease.amount),
      watched: lease.watched,
      tokenProgram: TOKEN_PROGRAM,
      quoteTokenProgram: TOKEN_PROGRAM,
    });
    const armSignature = await confirm(chain, owner, [arm]);
    const [guard] = await findGuardPda({ owner: owner.address, mint: lease.mint }, { programAddress: chain.program });
    await practice.dump(lease.mint);
    while (Date.now() - started < timeoutMs) {
      await new Promise((r) => setTimeout(r, 2_000));
      const got = await chain.many([guard, lease.ownerQuoteAccount]);
      if (!got.has(guard)) {
        const proceeds = tokenAccount(got.get(lease.ownerQuoteAccount))?.amount ?? 0n;
        await practice.dump(lease.mint, 'rest');
        return { at, ok: proceeds > 0n, seconds: (Date.now() - started) / 1000, owner: owner.address, mint: lease.mint, armSignature, proceeds: proceeds.toString() };
      }
    }
    return { at, ok: false, seconds: (Date.now() - started) / 1000, owner: owner.address, mint: lease.mint, armSignature, error: 'No sale in time' };
  } catch (e) {
    return { at, ok: false, seconds: (Date.now() - started) / 1000, error: String(e).slice(0, 300) };
  }
}
