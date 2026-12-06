// Mutation testing, a repository rule (CONTRIBUTING.md, Tests): never lower
// the break threshold. Modules that only the localnet tests reach run in
// stryker.localnet.config.mjs, nightly, with a validator.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  mutate: [
    'src/**/*.ts',
    // Entry points: wiring only, run by the localnet e2e.
    '!src/main.ts',
    '!src/cli.ts',
    '!src/shadow/main.ts',
    // Reached only on a validator: stryker.localnet.config.mjs.
    '!src/practice.ts',
    '!src/lease.ts',
    '!src/canary.ts',
    '!src/scenario.ts',
    '!src/send.ts',
  ],
  reporters: ['clear-text', 'progress', 'json'],
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  thresholds: { high: 90, low: 80, break: 80 },
  incremental: true,
  incrementalFile: 'reports/mutation/stryker-incremental.json',
  tempDirName: '.stryker-tmp',
  coverageAnalysis: 'perTest',
};
