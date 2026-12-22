import playwright from 'eslint-plugin-playwright'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: ['node_modules/**', 'test-results/**', 'playwright-report/**'],
  },
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommended, playwright.configs['flat/recommended']],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/require-await': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The live picker spec needs an API key, so it skips itself when one is absent.
    files: ['tests/live.spec.ts'],
    rules: { 'playwright/no-skipped-test': 'off' },
  },
  {
    // Assertions live in specs, not in the host, the stubs, page objects or fixtures.
    files: ['ceros/**/*.ts', 'fixtures/**/*.ts', 'host/**/*.ts', 'pages/**/*.ts'],
    rules: {
      'playwright/no-conditional-in-test': 'off',
      'playwright/no-standalone-expect': 'off',
    },
  },
)
