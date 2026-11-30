import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'json', 'html'],
      exclude: ['src/generated/**', 'dist/**'],
      // Baselines measured on 2026-11-30 (see docs/testing.md):
      // lines 67.90, branches 55.82, functions 61.39, statements 67.52.
      // Thresholds sit just below those measurements so regressions fail CI.
      thresholds: {
        lines: 67,
        branches: 55,
        functions: 61,
        statements: 67,
      },
    },
  },
});
