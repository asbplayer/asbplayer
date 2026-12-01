import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        testTimeout: 30_000,
        // Jest's timeout also covered hooks.
        hookTimeout: 30_000,
        root: import.meta.dirname,
        include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
        setupFiles: ['./vitest.setup.cjs'],
    },
});
