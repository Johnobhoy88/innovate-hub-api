module.exports = {
  env: {
    node: true,
    es2021: true,
    jest: true,
  },
  extends: [
    'eslint:recommended',
    'plugin:security/recommended-legacy',
    'prettier',
  ],
  plugins: ['security'],
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  rules: {
    // Error prevention
    'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],

    // Security
    'security/detect-object-injection': 'warn',
    'security/detect-non-literal-regexp': 'warn',
    'security/detect-non-literal-fs-filename': 'off', // We validate paths

    // Best practices
    'eqeqeq': ['error', 'always'],
    'curly': ['error', 'all'],
    'no-var': 'error',
    'prefer-const': 'error',
    'no-throw-literal': 'error',

    // Style (handled by Prettier, but some semantic ones)
    'no-multiple-empty-lines': ['error', { max: 2 }],
  },
  overrides: [
    {
      // Relaxed rules for test files
      files: ['**/*.test.js', '**/tests/**/*.js'],
      rules: {
        'no-console': 'off',
        'security/detect-object-injection': 'off',
      },
    },
  ],
};
