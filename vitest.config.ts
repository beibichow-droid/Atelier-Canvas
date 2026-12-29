import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['**/__MACOSX/**', '**/node_modules/**', '**/dist/**'],
    environment: 'node',
  },
});
