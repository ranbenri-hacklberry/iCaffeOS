import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';

// Baseline for a codebase that predates linting: rules that point at real bugs fail the run,
// style and dead-code findings are warnings to clean up over time. TypeScript files are not
// linted yet (that needs typescript-eslint).
export default [
    {
        ignores: [
            'dist/**', 'android/**', 'public/**', '**/*.bak*', '**/*.backup.*', '**/_HYBRID_*',
            'src/**/_archive/**', 'src/**/_deprecated/**'
        ]
    },
    js.configs.recommended,
    {
        files: ['src/**/*.{js,jsx}'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            // Vite replaces process.env.NODE_ENV at build time.
            globals: { ...globals.browser, process: 'readonly' },
            parserOptions: { ecmaFeatures: { jsx: true } }
        },
        plugins: { 'react-hooks': reactHooks },
        rules: {
            'react-hooks/rules-of-hooks': 'error',
            'react-hooks/exhaustive-deps': 'warn'
        }
    },
    {
        // Electron main/preload entry points are CommonJS.
        files: ['src/main.js', 'src/preload.js'],
        languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } }
    },
    {
        files: ['backend/**/*.js', 'backend_server.js', 'production_server.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node }
        }
    },
    {
        files: ['**/*.test.{js,jsx}', 'src/test/**'],
        languageOptions: { globals: { ...globals.node, ...globals.vitest } }
    },
    {
        rules: {
            'no-unused-vars': 'warn',
            'no-empty': 'warn',
            'no-useless-escape': 'warn',
            'no-case-declarations': 'warn',
            'no-prototype-builtins': 'warn',
            'no-useless-catch': 'warn',
            'no-control-regex': 'warn',
            'no-unused-private-class-members': 'warn',
            'no-useless-assignment': 'warn',
            'preserve-caught-error': 'off'
        }
    }
];
