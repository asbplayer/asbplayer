import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

const root = import.meta.dirname;

export default defineConfig({
    plugins: [WxtVitest()],
    resolve: {
        alias: [{ find: /^@\/(.*)$/, replacement: path.resolve(root, 'src/$1') }],
    },
    test: {
        environment: 'jsdom',
        // Preserve Jest's jsdom document URL.
        environmentOptions: { jsdom: { url: 'http://localhost/' } },
        include: ['src/**/*.test.wxt.{ts,tsx}'],
        setupFiles: ['../common/vitest.jsdom.setup.cjs'],
    },
});
