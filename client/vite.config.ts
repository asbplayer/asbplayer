import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createHtmlPlugin } from 'vite-plugin-html';
import { VitePWA } from 'vite-plugin-pwa';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import project from '../project.json' with { type: 'json' };
import { createFfmpegBuildConfig } from '@project/client/ffmpeg-build';
import { mediaFileTypes } from '@project/common/media-sources/media-file-types';
import { shareTargetField, shareTargetPath } from '@project/client/src/pwa/shared-files';

export default defineConfig(async ({ mode, isPreview }) => {
    const env = loadEnv(mode, process.cwd());
    const appUrl = new URL(project.urls.app);
    if (env.VITE_APP_DOMAIN) appUrl.host = env.VITE_APP_DOMAIN;
    const domain = appUrl.host;
    const base = env.VITE_APP_BASE_PATH || '/';
    const candidate = ['1', 'true'].includes(env.VITE_FFMPEG_CANDIDATE?.toLowerCase());
    const ffmpeg = await createFfmpegBuildConfig({ candidate, base, prepare: !isPreview });
    return {
        base,
        define: ffmpeg.define,
        resolve: {
            tsconfigPaths: true,
        },
        build: {
            sourcemap: true,
        },
        plugins: [
            react(),
            createHtmlPlugin({
                inject: {
                    data: {
                        projectName: project.names.short,
                        defaultLanguage: project.defaultLanguage,
                        plausible:
                            mode === 'production'
                                ? `<script defer data-domain="${domain}" src="https://plausible.io/js/script.js"></script>`
                                : '',
                        url: new URL(base, appUrl).href,
                    },
                },
            }),
            viteStaticCopy({
                targets: [
                    {
                        src: '../common/locales',
                        dest: '',
                    },
                    {
                        src: '../common/assets',
                        dest: '',
                    },
                    {
                        src: '../common/extension.json',
                        dest: '',
                    },
                    ...ffmpeg.copyTargets,
                ],
            }),
            VitePWA({
                strategies: 'injectManifest',
                srcDir: 'src',
                filename: 'sw.ts',
                registerType: 'prompt',
                includeAssets: ['locales/*.json', 'background-colored.png'],
                manifest: {
                    short_name: project.names.short,
                    name: project.names.long,
                    description: 'A browser-based media player for mining sentences from subtitles',
                    icons: [
                        {
                            src: 'favicon.ico',
                            sizes: '48x48 32x32 16x16',
                            type: 'image/x-icon',
                        },
                        {
                            src: 'logo192.png',
                            type: 'image/png',
                            sizes: '192x192',
                        },
                        {
                            src: 'logo512.png',
                            type: 'image/png',
                            sizes: '512x512',
                        },
                    ],
                    start_url: '.',
                    display: 'standalone',
                    theme_color: '#ff1f62',
                    background_color: '#121212',
                    orientation: 'any',
                    file_handlers: [{ action: '.', accept: mediaFileTypes }],
                    share_target: {
                        action: `./${shareTargetPath}`,
                        method: 'POST',
                        enctype: 'multipart/form-data',
                        params: {
                            files: [
                                {
                                    name: shareTargetField,
                                    accept: [...Object.keys(mediaFileTypes), ...Object.values(mediaFileTypes).flat()],
                                },
                            ],
                        },
                    },
                },
                devOptions: {
                    enabled: false,
                },
                injectManifest: {
                    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
                    globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,txt}'],
                    globIgnores: ['**/ffmpeg/**'],
                },
            }),
        ],
        server: {
            open: true,
            host: project.development.host,
            port: project.development.port,
        },
    };
});
