import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'client/tests/**/*.test.tsx'],
    environment: 'node',
  },
});
