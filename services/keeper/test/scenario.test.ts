// Practice tooling without a validator: which cluster an RPC serves,
// airdrops, an existing config.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, KeyPairSigner } from '@solana/kit';

import type { Chain } from '../src/chain';
import { GENESIS, SOL, airdrop, clusterOf, ensureConfig } from '../src/scenario';

const at = (url: string, genesis: string) => ({ url, rpc: { getGenesisHash: () => ({ send: async () => genesis }) } }) as unknown as Chain;

afterEach(() => vi.useRealTimers());

describe('clusterOf', () => {
  it('knows devnet by its genesis hash', async () => {
    expect(SOL).toBe(1_000_000_000n);
    expect(await clusterOf(at('https://api.devnet.solana.com', GENESIS.devnet))).toBe('devnet');
    expect(GENESIS.devnet).toBe('EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
  });

  it('refuses mainnet wherever it is served', async () => {
    await expect(clusterOf(at('http://localhost:8899', GENESIS.mainnet))).rejects.toThrow('This tool never runs on mainnet');
    expect(GENESIS.mainnet).toBe('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
  });

  it('takes any other genesis as localnet only on a local host', async () => {
    for (const url of ['http://localhost:8899', 'http://127.0.0.1:8899', 'http://host.docker.internal:8899']) {
      expect(await clusterOf(at(url, 'other'))).toBe('localnet');
    }
    await expect(clusterOf(at('https://rpc.example.com', 'other'))).rejects.toThrow('Unknown cluster at https://rpc.example.com');
  });
});

describe('airdrop', () => {
  function chain(statuses: (string | null)[]) {
    const calls: { method: string; args: unknown[] }[] = [];
    const c = {
      rpc: {
        requestAirdrop: (...args: unknown[]) => ({ send: async () => (calls.push({ method: 'requestAirdrop', args }), 'sig') }),
        getSignatureStatuses: (...args: unknown[]) => ({
          send: async () => {
            calls.push({ method: 'getSignatureStatuses', args });
            const s = statuses.length > 1 ? statuses.shift()! : statuses[0];
            return { value: [s === null ? null : { confirmationStatus: s }] };
          },
        }),
      },
    } as unknown as Chain;
    return { c, calls };
  }

  it('asks for the amount and waits until confirmed or finalized', async () => {
    vi.useFakeTimers();
    const { c, calls } = chain([null, 'processed', 'confirmed']);
    const p = airdrop(c, 'addr' as Address, 7n);
    await vi.advanceTimersByTimeAsync(499);
    expect(calls.filter((x) => x.method === 'getSignatureStatuses')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(501);
    await p;
    expect(calls[0]).toEqual({ method: 'requestAirdrop', args: ['addr', 7n] });
    expect(calls.slice(1).every((x) => JSON.stringify(x.args) === '[["sig"]]')).toBe(true);
    expect(calls).toHaveLength(4);
    vi.useRealTimers();
    await airdrop(chain(['finalized']).c, 'addr' as Address, 1n);
  });

  it('gives up after the tries it was given', async () => {
    vi.useFakeTimers();
    const { c, calls } = chain(['processed']);
    const p = airdrop(c, 'addr' as Address, 1n).catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(40 * 500);
    expect(await p).toBe('Airdrop not confirmed');
    expect(calls.filter((x) => x.method === 'getSignatureStatuses')).toHaveLength(40);
  });
});

describe('ensureConfig', () => {
  it('keeps an existing config and its practice quote mint', async () => {
    const c = { config: async () => ({ quoteMints: ['quote0', 'quote1'] }) } as unknown as Chain;
    const log = vi.fn();
    expect(await ensureConfig(c, {} as KeyPairSigner, 'keeper' as Address, log)).toBe('quote0');
    expect(log).not.toHaveBeenCalled();
  });
});
