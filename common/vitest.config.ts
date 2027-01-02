import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        // Reuse jsdom per worker; vmForks recycles workers cheaply.
        pool: 'vmForks',
        environment: 'jsdom',
        include: ['**/*.test.{ts,tsx}'],
        exclude: ['**/node_modules/**', '**/dist/**'],
        setupFiles: ['../ffmpeg/vitest.setup.cjs', './vitest.jsdom.setup.cjs'],
    },
});
