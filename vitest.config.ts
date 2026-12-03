import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'shared/src'),
    },
  },
  test: {
    include: ['shared/tests/**/*.test.ts'],
    environment: 'happy-dom',
    globals: true,
  },
});
