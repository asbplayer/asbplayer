import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.{ts,tsx}', '*.test.{ts,tsx}'],
        setupFiles: ['../ffmpeg/vitest.setup.cjs', '../common/vitest.jsdom.setup.cjs'],
    },
});
