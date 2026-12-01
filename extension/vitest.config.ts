import path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig({
    resolve: {
        alias: [
            { find: /^@\/(.*)$/, replacement: path.resolve(root, 'src/$1') },
            {
                find: '@qgustavor/srt-parser',
                replacement: path.resolve(root, '../common/node_modules/@qgustavor/srt-parser/src/index.ts'),
            },
        ],
    },
    test: {
        environment: 'jsdom',
        // Preserve Jest's jsdom document URL.
        environmentOptions: { jsdom: { url: 'http://localhost/' } },
        include: ['src/**/*.test.{ts,tsx}'],
    },
});
