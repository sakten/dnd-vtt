import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'artifacts/**', 'server/data/**', 'test-images/**', 'lab/**', 'client/src/lab/**', '_walls-lab.mjs'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['client/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Границы слоёв: клиент говорит с сервером только через socket, не импортом.
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['server', 'server/*'], message: 'client не импортирует server — только socket-контракт из shared' }] },
      ],
    },
  },
  {
    files: ['server/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['client', 'client/*'], message: 'server не импортирует client — общий код выносится в shared' }] },
      ],
    },
  },
  {
    files: ['shared/src/**/*.{ts,tsx}'],
    rules: {
      // shared — чистый слой: ни UI, ни сервера.
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['client', 'client/*', 'server', 'server/*'], message: 'shared не импортирует client/server' }] },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  prettier
);
