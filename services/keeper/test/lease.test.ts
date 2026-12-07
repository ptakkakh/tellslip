import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadCoins } from '../src/lease';

describe('loadCoins', () => {
  it("reads only this cluster's coins, and only JSON files", () => {
    const dir = mkdtempSync(join(tmpdir(), 'tellslip-coins-'));
    writeFileSync(join(dir, 'devnet-a.json'), JSON.stringify({ cluster: 'devnet', mint: 'a' }));
    writeFileSync(join(dir, 'localnet-b.json'), JSON.stringify({ cluster: 'localnet', mint: 'b' }));
    writeFileSync(join(dir, 'devnet-c.json'), JSON.stringify({ cluster: 'devnet', mint: 'c' }));
    writeFileSync(join(dir, 'notes.txt'), 'not a coin');
    expect(loadCoins(dir, 'devnet').map((c) => c.mint).sort()).toEqual(['a', 'c']);
    expect(loadCoins(dir, 'localnet').map((c) => c.mint)).toEqual(['b']);
  });
});
