import { defineConfig } from 'wxt';
import type { PublicPathEntry, ResolvedPublicFile, UserManifest, Wxt } from 'wxt';
import fs from 'node:fs';
import path from 'node:path';
import project from '../project.json' with { type: 'json' };
import { extensionReleaseInfo } from '../scripts/extension-release-info.ts';

const commonAssets = [
    { srcDir: path.resolve(__dirname, '../common/locales'), destDir: 'asbplayer-locales' },
    { srcDir: path.resolve(__dirname, '../common/assets'), destDir: 'assets' },
];

const moveToPublicAssets = (srcPath: string, destPath: string, files: ResolvedPublicFile[]) => {
    const srcFiles = fs.readdirSync(srcPath);
    for (const file of srcFiles) {
        files.push({
            absoluteSrc: path.resolve(srcPath, file),
            relativeDest: `${destPath}/${file}`,
        });
    }
};

const addToPublicPathsType = (srcPath: string, destPath: string, paths: PublicPathEntry[]) => {
    const srcFiles = fs.readdirSync(srcPath);
    for (const file of srcFiles) {
        paths.push(`${destPath}/${file}`);
    }
};

const extName = project.names.short;
const releaseInfo = extensionReleaseInfo(project);
const extTitle = (isDev: boolean) => {
    const devLabel = isDev ? ' (Dev)' : '';
    return `${extName}${devLabel}`;
};

// See https://wxt.dev/api/config.html
export default defineConfig({
    modules: ['@wxt-dev/module-react'],
    srcDir: 'src',
    // WXT auto-imports globals like `browser` and `storage` via unimport, which scans source files
    // for bare identifiers matching those names and injects a matching `import` statement. This should
    // only happen in the extension's own source, not other packages like `common` that don't have wxt
    // installed. Scanning those too can inject unresolvable imports and break the build.
    imports: {
        // `include` is consumed by unimport's unplugin but missing from WXT's type.
        // @ts-expect-error -- honored at runtime
        include: [/extension\/src\//],
    },
    vite: () => ({
        plugins: [
            {
                name: 'project-html',
                transformIndexHtml: (html) =>
                    html
                        .replaceAll('__PROJECT_NAME__', project.names.short)
                        .replaceAll('__DEFAULT_LANGUAGE__', project.defaultLanguage),
            },
            {
                name: 'watch-common',
                configureServer(server) {
                    server.watcher.add(path.resolve(__dirname, '../common'));
                },
            },
        ],
        build: {
            sourcemap: true,
        },
    }),
    zip: {
        sourcesRoot: '..',
        includeSources: ['patches/**'],
        sourcesTemplate: `${releaseInfo.sourcesTemplate}.zip`,
    },
    hooks: {
        'config:resolved': (wxt: Wxt) => {
            const artifactTemplate =
                wxt.config.browser === 'firefox-android'
                    ? releaseInfo.firefoxAndroidTemplate
                    : wxt.config.browser === 'firefox'
                      ? releaseInfo.firefoxTemplate
                      : releaseInfo.chromeTemplate;
            wxt.config.zip.artifactTemplate = `${artifactTemplate}.zip`;
        },
        'build:publicAssets': (wxt: Wxt, files: ResolvedPublicFile[]) => {
            for (const { srcDir, destDir } of commonAssets) {
                moveToPublicAssets(srcDir, destDir, files);
            }
        },
        'prepare:publicPaths': (wxt: Wxt, paths: PublicPathEntry[]) => {
            for (const { srcDir, destDir } of commonAssets) {
                addToPublicPathsType(srcDir, destDir, paths);
            }
            paths.push('content-scripts/video.css');
        },
        'build:manifestGenerated': (wxt: Wxt, manifest: Browser.runtime.Manifest) => {
            const isDev = wxt.config.mode === 'development';
            const title = extTitle(isDev);
            if (manifest.sidebar_action) {
                // Workaround wxt automatically assigning the raw __PROJECT_NAME__ token in side-panel/index.html
                // to the default_title.
                manifest.sidebar_action.default_title = title;
            }
        },
    },
    manifest: ({ browser, mode }) => {
        const { version } = project;
        const isDev = mode === 'development';
        const title = extTitle(isDev);
        const name = `${title}: Language-learning with subtitles`;

        let manifest: UserManifest = {
            name,
            description: '__MSG_extensionDescription__',
            version,
            action: { default_title: title },
            default_locale: project.defaultLanguage,
            icons: {
                '16': 'icon/icon16.png',
                '48': 'icon/icon48.png',
                '128': 'icon/icon128.png',
            },
            web_accessible_resources: [
                {
                    resources: [
                        'chunks/*',
                        'fonts/*',
                        'asbplayer-locales/*',
                        'icon/image.png',
                        'netflix-page.js',
                        'crunchyroll-page.js',
                        'youtube-page.js',
                        'stremio-page.js',
                        'tver-page.js',
                        'bandai-channel-page.js',
                        'amazon-prime-page.js',
                        'hulu-page.js',
                        'iwanttfc-page.js',
                        'disney-plus-page.js',
                        'apps-disney-plus-page.js',
                        'viki-page.js',
                        'unext-page.js',
                        'emby-jellyfin-page.js',
                        'osnplus-page.js',
                        'bilibili-page.js',
                        'nrk-tv-page.js',
                        'plex-page.js',
                        'areena-yle-page.js',
                        'hbo-max-page.js',
                        'nijapanese-page.js',
                        'base-generic-page.js',
                        'aggressive-generic-page.js',
                        'svt-play-page.js',
                        'ur-play-page.js',
                        'hulu-jp-page.js',
                        'rutube-page.js',
                        'okru-page.js',
                        'vkvideo-page.js',
                        'dreaming-page.js',
                        'npo-start-page.js',
                        'twitch-page.js',
                        'archive-page.js',
                        'drtv-page.js',
                        'tv2-play-page.js',
                        'viaplay-page.js',
                        'anki-ui.js',
                        'mp3-encoder-worker.js',
                        'pgs-parser-worker.js',
                        'video-data-sync-ui.js',
                        'video-select-ui.js',
                        'notification-ui.js',
                        'notification-stack-ui.html',
                        'mobile-video-overlay-ui.html',
                        'statistics-overlay-ui.html',
                        'statistics-overlay-one-uncollected-ui.html',
                        'statistics-overlay-one-uncollected-ui.js',
                        'page-favicons/*',
                        'content-scripts/video.css',
                        'js/ui-frame-head.js',
                    ],
                    matches: ['<all_urls>'],
                },
            ],
        };

        let commands: Browser.runtime.Manifest['commands'] = {
            'copy-subtitle': {
                description: '__MSG_shortcutMineSubtitleDescription__',
            },
            'copy-subtitle-with-dialog': {
                suggested_key: {
                    default: 'Ctrl+Shift+X',
                    mac: 'MacCtrl+Shift+X',
                },
                description: '__MSG_shortcutMineSubtitleAndOpenDialogDescription__',
            },
            'update-last-card': {
                suggested_key: {
                    default: 'Ctrl+Shift+U',
                    mac: 'MacCtrl+Shift+U',
                },
                description: '__MSG_shortcutUpdateLastCardDescription__',
            },
            'toggle-video-select': {
                suggested_key: {
                    default: 'Ctrl+Shift+F',
                    mac: 'MacCtrl+Shift+F',
                },
                description: '__MSG_shortcutSelectSubtitleTrackDescription__',
            },
            'export-card': {
                description: '__MSG_shortcutExportCardDescription__',
            },
            'take-screenshot': {
                description: '__MSG_shortcutTakeScreenshotDescription__',
            },
            'toggle-recording': {
                description: '__MSG_shortcutToggleRecordingDescription__',
            },
        };

        if (isDev) {
            commands['wxt:reload-extension'] = {
                description: 'Reload the extension during development',
                // Normally there is a suggested key for this, but Chrome only supports up to 4 suggested keys.
                // suggested_key: {
                //     default: 'Alt+R',
                // },
            };
        }

        let permissions = ['tabs', 'storage', 'unlimitedStorage', 'clipboardWrite'];

        if (browser === 'chrome') {
            permissions = [...permissions, 'tabCapture', 'activeTab', 'contextMenus', 'sidePanel', 'offscreen'];

            const key = isDev
                ? {}
                : {
                      key: project.extension.chrome.key,
                  };

            manifest = {
                ...manifest,
                ...key,
                minimum_chrome_version: project.extension.chrome.minimumVersion,
                commands,
            };
        }

        if (browser === 'firefox') {
            permissions = [...permissions, 'contextMenus'];

            commands = {
                _execute_sidebar_action: {
                    description: '__MSG_shortcutOpenSidePanel__',
                },
                ...commands,
            };

            const gecko = isDev
                ? {
                      id: `${extName}-dev-${version}@example.com`,
                  }
                : {
                      id: project.extension.firefox.id,
                  };

            manifest = {
                ...manifest,
                host_permissions: ['<all_urls>'],
                sidebar_action: {
                    default_panel: 'index.html',
                },
                commands,
                browser_specific_settings: {
                    gecko,
                },
            };
        }

        if (browser === 'firefox-android') {
            const geckoId = isDev
                ? `${extName}-android-dev-${version}@example.com`
                : project.extension.firefoxAndroid.id;

            manifest = {
                ...manifest,
                host_permissions: ['<all_urls>'],
                browser_specific_settings: {
                    gecko: {
                        id: geckoId,
                    },
                    gecko_android: {},
                },
            };
        }

        return {
            ...manifest,
            permissions,
        };
    },
});
