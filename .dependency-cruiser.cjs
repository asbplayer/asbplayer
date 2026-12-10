/** @type {import('dependency-cruiser').IConfiguration} */

// Matches common/ui and nested ui directories such as common/app/ui.
const commonUiPath = '^common/.*/ui(/|$)|^common/ui(/|$)';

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
            comment: 'Anything outside a ui directory and the app shell must not depend on UI.',
            from: {
                path: '^common/',
                pathNot: `^common/app/|${commonUiPath}`,
            },
            to: { path: `${commonUiPath}|^common/app/` },
        },
        {
            name: 'ui-no-app',
            severity: 'error',
            comment: 'Shared UI must not depend on the app layer.',
            from: { path: '^common/ui/' },
            to: { path: '^common/app/' },
        },
        {
            name: 'app-no-ui',
            severity: 'error',
            comment: 'App code outside a ui directory must not depend on UI.',
            from: {
                path: '^common/app/',
                pathNot: `^common/app/index[.]ts$|${commonUiPath}`,
            },
            to: { path: commonUiPath },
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
