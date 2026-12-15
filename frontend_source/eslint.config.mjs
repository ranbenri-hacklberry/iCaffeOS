// Minimal ESLint flat config (PR #2). Focused on real bugs, not style.
// Not wired into the build; run with: npx eslint@9 -c eslint.config.mjs <files>
// (requires eslint, @eslint/js, eslint-plugin-react-hooks, globals as devDependencies).
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
    {
        ignores: ['dist/**', 'build/**', 'node_modules/**', 'android/**', 'ios/**', 'public/**', '**/*.min.js', 'backend_server_copy.js'],
    },
    {
        files: ['src/**/*.{js,jsx}'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            parserOptions: { ecmaFeatures: { jsx: true } },
            globals: { ...globals.browser, ...globals.node },
        },
        plugins: { 'react-hooks': reactHooks },
        rules: {
            ...js.configs.recommended.rules,
            'react-hooks/rules-of-hooks': 'error',
            'react-hooks/exhaustive-deps': 'warn',
            'no-unused-vars': 'off',
            'no-empty': 'off',
            'no-undef': 'error',
            'no-dupe-keys': 'error',
            'no-unreachable': 'warn',
        },
    },
    {
        files: ['backend/**/*.js', '*.js', '*.mjs'],
        languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
        rules: { ...js.configs.recommended.rules, 'no-unused-vars': 'off', 'no-empty': 'off' },
    },
];
