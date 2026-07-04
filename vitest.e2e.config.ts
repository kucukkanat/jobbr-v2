import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

// E2E tests — these hit the REAL OpenRouter API using OPENROUTER_API_KEY from .env.
// Kept in a separate command (per constitution: never bundled with unit run).
export default defineConfig({
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./test/setup.e2e.ts'],
    include: ['test/e2e/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Real network calls — keep serial to be gentle on rate limits.
    fileParallelism: false,
    retry: 1,
  },
});
