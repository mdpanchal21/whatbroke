import next from '@next/eslint-plugin-next'
import eslint from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig(
  globalIgnores(['**/.next/', '**/next-env.d.ts', '**/coverage/', 'generated/', 'demo/python-app/', 'apps/api/drizzle/']),
  eslint.configs.recommended,
  { files: ['**/*.{js,mjs}'], languageOptions: { globals: globals.node } },
  {
    files: ['**/*.{ts,tsx,mts}'],
    extends: [tseslint.configs.recommended],
    languageOptions: {
      parserOptions: { projectService: { allowDefaultProject: ['apps/api/drizzle.config.ts', 'apps/web/vitest.config.mts'] } },
    },
    rules: {
      // A forgotten "await" hides errors, so ignoring a promise must be written as "void".
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, next.configs.recommended, next.configs['core-web-vitals']],
    settings: { next: { rootDir: 'apps/web' } },
  },
)
