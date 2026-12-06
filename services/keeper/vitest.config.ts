import { defineConfig } from 'vitest/config';

// Coverage bars are a repository rule (CONTRIBUTING.md, Tests): never lower them.
export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/.stryker-tmp/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // Entry points only read the environment and start loops; the localnet
      // e2e runs them.
      exclude: ['src/main.ts', 'src/cli.ts', 'src/shadow/main.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
