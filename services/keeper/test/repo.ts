// The repository root, found by walking up, so the tests also run from
// Stryker's sandbox copy of this package.
import { existsSync } from 'node:fs';

export function repoRoot(): URL {
  let dir = new URL('./', import.meta.url);
  for (let i = 0; i < 12; i++) {
    if (existsSync(new URL('programs/tellslip/Cargo.toml', dir))) return dir;
    dir = new URL('../', dir);
  }
  throw new Error('Repository root not found');
}
