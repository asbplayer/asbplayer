import js from '@eslint/js';
import importPlugin from 'eslint-plugin-import';
import reactRecommended from 'eslint-plugin-react/configs/recommended.js';
import reactHooks from 'eslint-plugin-react-hooks';
import typescriptParser from '@typescript-eslint/parser';
import tseslint from 'typescript-eslint';
import globals from 'globals';

const globalsBrowser = { ...globals.browser };

if (!('AudioWorkletGlobalScope' in globalsBrowser)) {
    // This particular key in the globals object has a trailing space, so for now we work around that problem here
    globalsBrowser['AudioWorkletGlobalScope'] = globalsBrowser['AudioWorkletGlobalScope '];
    delete globalsBrowser['AudioWorkletGlobalScope '];
}

export default [
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['**/*.{js,mjs,cjs,jsx,mjsx,ts,tsx,mtsx}'],
        ...reactRecommended,
        rules: {
            ...reactRecommended.rules,
            ...reactHooks.configs.recommended.rules,
            curly: ['error', 'multi-line', 'consistent'],
            'react/jsx-uses-react': 'off',
            'react/react-in-jsx-scope': 'off',
            'react/prop-types': 'off',
            'import/no-duplicates': 'error',
            'no-restricted-properties': [
                'error',
                { object: 'console', property: 'log', message: 'Use asbLog.' },
                { object: 'console', property: 'info', message: 'Use asbInfo.' },
                { object: 'console', property: 'warn', message: 'Use asbWarn.' },
                { object: 'console', property: 'error', message: 'Use asbError.' },
                { object: 'console', property: 'debug', message: 'Use the asbplayer logging functions.' },
                { object: 'console', property: 'trace', message: 'Use the asbplayer logging functions.' },
                { object: 'console', property: 'assert', message: 'Use the asbplayer logging functions.' },
                { object: 'clipboard', property: 'write', message: 'Use clipboardWrite.' },
                { object: 'clipboard', property: 'writeText', message: 'Use clipboardWrite.' },
            ],
            'no-restricted-syntax': [
                'error',
                {
                    selector: "MemberExpression[object.property.name='clipboard'][property.name=/^(write|writeText)$/]",
                    message: 'Use clipboardWrite.',
                },
                {
                    selector:
                        "MemberExpression[property.name='docs'][object.property.name='urls'][object.object.name='project']",
                    message:
                        "Use docsUrl(lang, path) from @project/common/util/project so the docs URL includes the user's language.",
                },
                {
                    selector: "MemberExpression[property.name='sendMessage'][object.property.name=/^(runtime|tabs)$/]",
                    message:
                        'Use send, sendToTab, request or requestFromTab from @project/extension/src/services/messaging so the call states whether it waits for a reply.',
                },
            ],
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: ['./*', '../*'],
                            message: 'Use @project imports instead of relative imports.',
                        },
                        {
                            regex: '^@mui/(material|icons-material)$',
                            message:
                                'Import MUI exports from their deep path (e.g. @mui/material/Button) so bundlers can tree-shake.',
                        },
                    ],
                },
            ],
        },
        plugins: {
            import: importPlugin,
            ...reactRecommended.plugins,
            'react-hooks': { rules: { ...reactHooks.rules } },
        },
        settings: {
            react: {
                version: 'detect',
            },
        },
        languageOptions: {
            ...reactRecommended.languageOptions,
            ecmaVersion: 'latest',
            sourceType: 'module',
            parser: typescriptParser,
            parserOptions: {
                ecmaFeatures: {
                    jsx: true,
                },
            },
            globals: {
                ...globals.serviceworker,
                ...globalsBrowser,
            },
        },
    },
    {
        files: ['**/index.{js,mjs,cjs,jsx,mjsx,ts,tsx,mtsx}'],
        rules: {
            'no-restricted-imports': 'off',
        },
    },
    {
        // Test files may assert against the raw base URL when checking docsUrl output.
        files: ['**/*.test.{js,mjs,cjs,jsx,mjsx,ts,tsx,mtsx}'],
        rules: {
            'no-restricted-syntax': 'off',
        },
    },
    {
        // docsUrl() itself is the only consumer allowed to assemble docs URLs from the raw base.
        files: ['common/util/project.ts'],
        rules: {
            'no-restricted-syntax': 'off',
        },
    },
    {
        // The messaging helpers are the only callers of the browser's sendMessage APIs.
        files: ['extension/src/services/messaging.ts'],
        rules: {
            'no-restricted-syntax': 'off',
        },
    },
    {
        files: ['ffmpeg/scripts/**/*.{js,mjs}'],
        rules: {
            'no-restricted-imports': 'off',
        },
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },
    {
        files: ['**/*.{ts,tsx,mtsx}'],
        plugins: {
            '@typescript-eslint': tseslint.plugin,
        },
        rules: {
            'import/consistent-type-specifier-style': ['error', 'prefer-top-level'],
            '@typescript-eslint/no-import-type-side-effects': 'error',
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/consistent-type-exports': 'error',
            '@typescript-eslint/no-unnecessary-type-assertion': 'error',
            '@typescript-eslint/return-await': 'error',
            '@typescript-eslint/await-thenable': 'error',
            '@typescript-eslint/no-floating-promises': 'error',
            '@typescript-eslint/no-misused-promises': [
                'error',
                {
                    checksVoidReturn: {
                        attributes: false,
                    },
                },
            ],
            '@typescript-eslint/no-explicit-any': 'off',
        },
        languageOptions: {
            parser: typescriptParser,
            parserOptions: {
                project: [
                    './common/tsconfig.json',
                    './client/tsconfig.eslint.json',
                    './extension/tsconfig.eslint.json',
                    './ffmpeg/tsconfig.eslint.json',
                ],
                tsconfigRootDir: import.meta.dirname,
            },
        },
    },
    {
        files: ['ffmpeg/src/**/*.{ts,tsx,mtsx}'],
        languageOptions: {
            parserOptions: {
                project: ['./ffmpeg/tsconfig.eslint.json'],
            },
        },
    },
];
