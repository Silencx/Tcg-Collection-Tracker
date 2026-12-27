// What ESLint looks for: mistakes, not style. Prettier owns the layout.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['data/', 'img/', 'reference/', '.claude/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'smart'],
      'no-var': 'error',
      'prefer-const': ['error', { destructuring: 'all' }],
      // `const { stamp, ...rest } = print` is how a field is left out.
      'no-unused-vars': ['error', { ignoreRestSiblings: true, varsIgnorePattern: '^_$' }],
    },
  },
  {
    files: ['js/**/*.js'],
    languageOptions: { globals: globals.browser },
    // The longest is 82 lines. Split a function that hits this; do not raise it.
    rules: { 'max-lines-per-function': ['error', { max: 90, skipComments: true, skipBlankLines: true }] },
  },
  { files: ['tools/**/*.mjs', 'eslint.config.js'], languageOptions: { globals: globals.node } },
  { files: ['sw.js'], languageOptions: { sourceType: 'script', globals: globals.serviceworker } },
  {
    // The tests give the app's modules a stand-in document, and match printed columns.
    files: ['tests/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-regex-spaces': 'off' },
  },
];
