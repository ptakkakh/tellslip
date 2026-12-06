import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Unit tests cover the app's logic in src/tellslip (the screens are covered by
// the Maestro flows in .maestro). Coverage bars are a repository rule
// (CONTRIBUTING.md, Tests): never lower them.
export default defineConfig({
  resolve: {
    alias: { 'react-native-mmkv': fileURLToPath(new URL('./test/mmkv.ts', import.meta.url)) },
  },
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/.stryker-tmp/**'],
    coverage: {
      provider: 'v8',
      include: ['src/tellslip/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
})
