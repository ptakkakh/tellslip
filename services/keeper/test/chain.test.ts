import { describe, expect, it } from 'vitest';
import { type Address, getAddressEncoder } from '@solana/kit';

import { tokenAccount, watchedBalance } from '../src/chain';

const MINT = 'So11111111111111111111111111111111111111112' as Address;
const DELEGATE = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' as Address;

function account(amount: bigint, delegate: Address | null, delegated: bigint) {
  const d = new Uint8Array(165);
  const v = new DataView(d.buffer);
  d.set(getAddressEncoder().encode(MINT), 0);
  v.setBigUint64(64, amount, true);
  if (delegate) {
    v.setUint32(72, 1, true);
    d.set(getAddressEncoder().encode(delegate), 76);
  }
  d[108] = 1;
  v.setBigUint64(121, delegated, true);
  return { address: MINT, owner: DELEGATE, data: d, lamports: 0n };
}

describe('token accounts', () => {
  it('reads amount and delegate', () => {
    expect(tokenAccount(account(5n, DELEGATE, 3n))).toEqual({ amount: 5n, delegate: DELEGATE, delegatedAmount: 3n });
    expect(tokenAccount(account(5n, null, 0n))?.delegate).toBeNull();
  });

  it('counts a closed or foreign account as zero', () => {
    expect(watchedBalance(undefined, MINT)).toBe(0n);
    expect(watchedBalance(account(9n, null, 0n), DELEGATE)).toBe(0n);
    expect(watchedBalance(account(9n, null, 0n), MINT)).toBe(9n);
  });
});
