import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      include: ['src/**'],
      // These two only start the real program. The setup guide's steps cover them.
      exclude: ['src/server.ts', 'src/database/migrate.ts'],
      reporter: ['text'],
      thresholds: { lines: 95, functions: 90, statements: 95, branches: 85 },
    },
  },
})
