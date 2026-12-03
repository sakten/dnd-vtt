import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

const layer = { ...globals.builtin, ...globals.es2022 };
const nodeOnly = { ...globals.node };
const browserOnly = { ...globals.browser };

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
    },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['client/src/**/*.{ts,tsx}'],
    languageOptions: { globals: browserOnly },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Границы слоёв: клиент говорит с сервером только через socket, не импортом.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['server', 'server/*', '**/server/**'], message: 'client не импортирует server — только socket-контракт из shared' },
            { group: ['node:*'], message: 'client не импортирует Node API — только browser/shared' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'process', message: 'client не использует process — Vite env через import.meta.env' },
        { name: 'Buffer', message: 'client не использует Node Buffer' },
        { name: 'require', message: 'client не использует CommonJS require' },
        { name: '__dirname', message: 'client не использует Node path globals' },
        { name: '__filename', message: 'client не использует Node path globals' },
        { name: 'module', message: 'client не использует CommonJS module' },
        { name: 'global', message: 'client не использует Node global' },
      ],
    },
  },
  {
    files: ['server/src/**/*.{ts,tsx}'],
    languageOptions: { globals: nodeOnly },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['client', 'client/*', '**/client/**'], message: 'server не импортирует client — общий код выносится в shared' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'server не использует browser globals' },
        { name: 'document', message: 'server не использует browser globals' },
        { name: 'localStorage', message: 'server не использует browser storage' },
        { name: 'sessionStorage', message: 'server не использует browser storage' },
        { name: 'navigator', message: 'server не использует browser globals' },
      ],
    },
  },
  {
    files: ['shared/src/**/*.{ts,tsx}'],
    ignores: ['shared/src/**/*.test.ts'],
    languageOptions: { globals: layer },
    rules: {
      // shared — чистый слой: ни UI, ни сервера, ни Node API.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['client', 'client/*', '**/client/**', 'server', 'server/*', '**/server/**'], message: 'shared не импортирует client/server' },
            { group: ['node:*'], message: 'shared не импортирует Node API — только изоморфный код' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'shared не использует browser globals' },
        { name: 'document', message: 'shared не использует browser globals' },
        { name: 'localStorage', message: 'shared не использует browser storage' },
        { name: 'sessionStorage', message: 'shared не использует browser storage' },
        { name: 'navigator', message: 'shared не использует browser globals' },
        { name: 'process', message: 'shared не использует Node process' },
        { name: 'Buffer', message: 'shared не использует Node Buffer' },
        { name: 'require', message: 'shared не использует CommonJS require' },
        { name: '__dirname', message: 'shared не использует Node path globals' },
        { name: '__filename', message: 'shared не использует Node path globals' },
        { name: 'module', message: 'shared не использует CommonJS module' },
        { name: 'global', message: 'shared не использует Node global' },
      ],
    },
  },
  {
    files: ['shared/src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../rules', '../rules/*', '../../rules/*', '../socket', '../socket/*', '../../socket/*'], message: 'domain не импортирует rules/socket' },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: nodeOnly,
    },
  },
  {
    // E2E-скрипты выполняют код в браузере через page.evaluate — им нужны browser globals.
    files: ['scripts/e2e/**/*.mjs', 'scripts/lib/e2e-*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  prettier
);
