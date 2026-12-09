/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
    forbidden: [
        {
            name: 'no-circular',
            severity: 'error',
            comment: 'Runtime cycles make initialization order and refactors unsafe.',
            from: {},
            to: { circular: true },
        },
        {
            name: 'no-self-barrel',
            severity: 'error',
            comment: 'Import from the defining module when inside common, not from the common package barrel.',
            from: { path: '^common/', pathNot: '^common/index[.]ts$' },
            to: { path: '^common/index[.]ts$' },
        },
        {
            name: 'domain-no-ui',
            severity: 'error',
            comment: 'Domain modules must not depend on the UI layer.',
            from: {
                path: '^common/(settings|dictionary-db|dictionary-statistics|playback|annotations|util|model|command|message|fetcher|media|media-fragment|offscreen-dom-cache|anki|yomitan|wanikani|subtitle-reader|subtitle-collection|subtitle-sources|audio-clip|audio-transcode|media-probe|embedded-subtitles|external-commands|key-binder|copy-history|file-selector|file-system-access|global-state|pages)/',
            },
            to: { path: '^common/(components|app|hooks|theme)/' },
        },
        {
            name: 'components-no-app-ui',
            severity: 'error',
            comment: 'Shared components must not depend on the app UI.',
            from: { path: '^common/components/' },
            to: { path: '^common/app/(components|hooks)/|^common/app/index[.]ts$' },
        },
    ],
    options: {
        doNotFollow: { path: 'node_modules' },
        includeOnly: '^(common|client|extension)/',
        exclude: {
            path: '(^|/)(node_modules|dist|build|\\.output|\\.wxt|\\.docusaurus)/|\\.test\\.(ts|tsx)$',
        },
        tsConfig: { fileName: 'tsconfig.depcruise.json' },
        tsPreCompilationDeps: false,
        enhancedResolveOptions: {
            exportsFields: ['exports'],
            conditionNames: ['import', 'require', 'node', 'default'],
        },
    },
};
