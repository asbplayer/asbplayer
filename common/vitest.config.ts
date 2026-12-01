import path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig({
    resolve: {
        alias: {
            // Load the ESM-only package from its TypeScript source.
            '@qgustavor/srt-parser': path.resolve(root, 'node_modules/@qgustavor/srt-parser/src/index.ts'),
        },
    },
    test: {
        // Reuse jsdom per worker; vmForks recycles workers cheaply.
        pool: 'vmForks',
        environment: 'jsdom',
        include: ['**/*.test.{ts,tsx}'],
        exclude: ['**/node_modules/**', '**/dist/**'],
        setupFiles: ['./vitest.setup.ts', '../ffmpeg/vitest.setup.cjs'],
    },
});
