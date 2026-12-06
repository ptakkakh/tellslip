// Mutation testing for the modules only a validator reaches (practice coins,
// leases, the canary, the e2e scenario, sending). Run nightly with
// TELLSLIP_LOCALNET set and a validator from programs/localnet. One worker:
// the tests share the validator's config and keeper. Never lower the break
// threshold (CONTRIBUTING.md, Tests).
import base from './stryker.config.mjs';

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  ...base,
  mutate: ['src/practice.ts', 'src/lease.ts', 'src/canary.ts', 'src/scenario.ts', 'src/send.ts'],
  jsonReporter: { fileName: 'reports/mutation/mutation-localnet.json' },
  incrementalFile: 'reports/mutation/stryker-incremental-localnet.json',
  concurrency: 1,
  timeoutMS: 120_000,
  timeoutFactor: 2,
};
