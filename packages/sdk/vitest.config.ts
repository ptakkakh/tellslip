import { defineConfig } from 'vitest/config';

// Coverage bars are a repository rule (CONTRIBUTING.md, Tests): never lower them.
export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/.stryker-tmp/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      exclude: ['src/generated/**', 'src/index.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
