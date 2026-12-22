import rawPagesConfig from '@project/extension/src/pages.json';
import type { PublicPath } from 'wxt/browser';
import { asbWarn } from '@project/common/log';
import { parseRegExp } from '@project/common/util/pattern';
import { isOnTutorialPage } from '@project/extension/src/services/tutorial';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import { SettingsProvider } from '@project/common/settings';
import type { MutablePageConfig, SettingsFormPageConfig, PageSettings } from '@project/common/settings';
import type { GenericPageConfig } from '@project/common/global-state';
import { ExtensionGlobalStateProvider } from '@project/extension/src/services/extension-global-state-provider';

interface PageConfigFile {
    pages: PageConfig[];
}

const pagesConfig = rawPagesConfig as PageConfigFile; // JSON imports widen string literals, including subtitleDiscoveryRequestTarget.

const baseGenericPageScript = 'base-generic-page.js';
const aggressiveGenericPageScript = 'aggressive-generic-page.js';

const safeRegExpTest = (pattern: string, value: string, field: string): boolean => {
    const regex = parseRegExp(pattern);
    if (!regex) {
        asbWarn('pages', `Invalid regex for ${field}: ${pattern}`);
        return false;
    }
    return regex.test(value);
};

const safeElementMatches = (element: Element, selector: string, field: string): boolean => {
    try {
        return element.matches(selector);
    } catch (error) {
        asbWarn('pages', `Invalid CSS selector for ${field}: ${selector}`, error);
        return false;
    }
};

export interface PageConfig {
    // Regex for URLs where script should be loaded
    host: string;

    // Hosts specified as literal strings, not to be evaluated as regexes
    literalHosts?: string[];

    // Key to link this config with page-specific settings
    key?: string;

    // Page script to load
    pageScript?: string;

    // Whether this is the generic fallback used for otherwise unsupported pages
    generic?: boolean;

    // Where subtitle discovery requests should originate. Generic discovery uses
    // the active video element so its event path identifies the video to inspect.
    subtitleDiscoveryRequestTarget?: 'document' | 'video';

    // Whether to refresh available subtitle tracks when the subtitle picker opens
    refreshSubtitleDataOnPickerOpen?: boolean;

    // Whether a changed media source identifies a new video even when the page URL is unchanged
    videoSrcChangesIndicateNewVideo?: boolean;

    // URL relative path regex where subtitle track data syncing is allowed
    syncAllowedAtPath?: string;

    // URL hash segment regex where subtitle track data syncing is allowed
    syncAllowedAtHash?: string;

    // Whether shadow roots should be searched for video elements on this page
    searchShadowRootsForVideoElements?: boolean;

    // Whether video elements with blank src should be bindable on this page
    allowVideoElementsWithBlankSrc?: boolean;

    // CSS selector for preferred videos that may auto-sync and should sort first in manual video selection
    preferredVideoElementSelector?: string;

    autoSync?: {
        // Whether to attempt to load detected subtitles automatically
        enabled: boolean;

        // Video src string regex for video elements that should be considered for auto-sync
        videoSrc?: string;

        // Exact video element ID for video elements that should be considered for auto-sync
        elementId?: string;
    };

    ignoreVideoElements?: {
        // CSS classes that should cause video elements to be ignored for binding
        class?: string;
        // CSS selector that should cause video elements to be ignored for binding
        selector?: string;
        // Styles that should cause video elements to be ignored for binding
        style?: { [key: string]: string };
    };

    // Whether to hide "remember track preferences" toggle
    hideRememberTrackPreferenceToggle?: boolean;
}

const settings = new SettingsProvider(new ExtensionSettingsStorage());
const globalState = new ExtensionGlobalStateProvider();

/** Applies user settings, shared by built-in page overrides and All Other Sites, on top of a page config. */
function pageConfigWithOverrides(page: PageConfig, overrides: MutablePageConfig): PageConfig {
    const autoSyncHasOverrides =
        (overrides.autoSyncEnabled ?? overrides.autoSyncVideoSrc ?? overrides.autoSyncElementId) !== undefined;
    const autoSync = autoSyncHasOverrides
        ? {
              enabled: overrides.autoSyncEnabled ?? page.autoSync?.enabled ?? false,
              videoSrc: overrides.autoSyncVideoSrc ?? page.autoSync?.videoSrc,
              elementId: overrides.autoSyncElementId ?? page.autoSync?.elementId,
          }
        : page.autoSync;

    const ignoreVideoElements =
        overrides.ignoreVideoElementsSelector !== undefined
            ? { ...page.ignoreVideoElements, selector: overrides.ignoreVideoElementsSelector }
            : page.ignoreVideoElements;

    return {
        ...page,
        syncAllowedAtPath: overrides.syncAllowedAtPath ?? page.syncAllowedAtPath,
        syncAllowedAtHash: overrides.syncAllowedAtHash ?? page.syncAllowedAtHash,
        searchShadowRootsForVideoElements:
            overrides.searchShadowRootsForVideoElements ?? page.searchShadowRootsForVideoElements,
        allowVideoElementsWithBlankSrc: overrides.allowVideoElementsWithBlankSrc ?? page.allowVideoElementsWithBlankSrc,
        videoSrcChangesIndicateNewVideo:
            overrides.videoSrcChangesIndicateNewVideo ?? page.videoSrcChangesIndicateNewVideo,
        preferredVideoElementSelector: overrides.preferredVideoElementSelector ?? page.preferredVideoElementSelector,
        autoSync,
        ignoreVideoElements,
    };
}

async function pageConfigsMergedWithSettingsOverrides(): Promise<PageConfigFile & { limitVideoDetection: boolean }> {
    const { streamingPages: pageSettings, streamingLimitVideoDetection } = await settings.get([
        'streamingPages',
        'streamingLimitVideoDetection',
    ]);
    const mergedPages = pagesConfig.pages.map((page) => {
        const settingsPage = pageSettings[page.key as keyof PageSettings];
        return {
            ...pageConfigWithOverrides(page, settingsPage.overrides ?? {}),
            literalHosts: settingsPage.additionalHosts,
        };
    });

    return { pages: mergedPages, limitVideoDetection: streamingLimitVideoDetection };
}

export async function currentPageDelegate(): Promise<PageDelegate> {
    const urlObj = new URL(window.location.href);
    const [mergedPageConfig, { genericSubtitleParser }] = await Promise.all([
        pageConfigsMergedWithSettingsOverrides(),
        globalState.get(['genericSubtitleParser']),
    ]);
    return pageDelegateForUrl(mergedPageConfig.pages, urlObj, {
        tutorial: isOnTutorialPage(),
        genericPage: genericSubtitleParser.pages[urlObj.host],
        limitVideoDetection: mergedPageConfig.limitVideoDetection,
    });
}

interface PageDelegateOptions {
    tutorial: boolean;
    genericPage?: GenericPageConfig;
    limitVideoDetection?: boolean;
}

export function pageDelegateForUrl(
    pages: readonly PageConfig[],
    urlObj: URL,
    { tutorial, genericPage, limitVideoDetection }: PageDelegateOptions
): PageDelegate {
    for (const page of pages) {
        if (
            safeRegExpTest(page.host, urlObj.host, 'host') ||
            (page.literalHosts !== undefined && page.literalHosts.includes(urlObj.host))
        ) {
            return new PageDelegate(page, urlObj);
        }
    }

    if (tutorial) {
        return new PageDelegate(
            {
                host: urlObj.host,
                pageScript: 'asbplayer-tutorial-page.js',
                autoSync: {
                    enabled: false,
                },
            },
            urlObj
        );
    }

    if (!genericPage && limitVideoDetection) {
        return new PageDelegate({ host: urlObj.host, autoSync: { enabled: false } }, urlObj, false);
    }

    genericPage ??= { parse: 'off' };
    const genericEnabled = genericPage.parse !== 'off';
    const aggressiveGenericSubtitleParserEnabled = genericPage.parse === 'aggressive';
    const genericPageConfig: PageConfig = {
        host: urlObj.host,
        ...(genericEnabled && {
            pageScript: aggressiveGenericSubtitleParserEnabled ? aggressiveGenericPageScript : baseGenericPageScript,
            generic: true,
            refreshSubtitleDataOnPickerOpen: true,
            searchShadowRootsForVideoElements: aggressiveGenericSubtitleParserEnabled,
        }),
        autoSync: { enabled: false },
    };
    return new PageDelegate(pageConfigWithOverrides(genericPageConfig, genericPage), urlObj);
}

export class PageDelegate {
    readonly config: PageConfig;
    readonly url: URL;

    constructor(
        config: PageConfig,
        url: URL,
        readonly detectVideo = true
    ) {
        this.config = config;
        this.url = url;
    }

    loadScripts() {
        if (this.config.pageScript === undefined) {
            return;
        }

        return injectPageScript(this.config.pageScript);
    }

    shouldIgnore(element: HTMLMediaElement) {
        if (this.config.ignoreVideoElements === undefined) {
            return false;
        }

        if (
            this.config.ignoreVideoElements.class &&
            element.classList.contains(this.config.ignoreVideoElements.class)
        ) {
            return true;
        }

        if (
            this.config.ignoreVideoElements.selector &&
            safeElementMatches(element, this.config.ignoreVideoElements.selector, 'ignoreVideoElements.selector')
        ) {
            return true;
        }

        if (this.config.ignoreVideoElements.style !== undefined) {
            for (const key of Object.keys(this.config.ignoreVideoElements.style)) {
                if (element.style[key as keyof CSSStyleDeclaration] === this.config.ignoreVideoElements.style[key]) {
                    return true;
                }
            }
        }

        return false;
    }

    videoElementPreference(element: HTMLMediaElement) {
        const selector = this.config.preferredVideoElementSelector;
        return !selector || safeElementMatches(element, selector, 'preferredVideoElementSelector') ? 0 : 1;
    }

    canAutoSync(element: HTMLMediaElement) {
        return (
            this.config.autoSync !== undefined &&
            this.config.autoSync.enabled &&
            (!this.config.preferredVideoElementSelector ||
                safeElementMatches(
                    element,
                    this.config.preferredVideoElementSelector,
                    'preferredVideoElementSelector'
                )) &&
            (!this.config.autoSync.elementId || element.id === this.config.autoSync.elementId) &&
            (!this.config.autoSync.videoSrc ||
                safeRegExpTest(this.config.autoSync.videoSrc, element.src, 'autoSync.videoSrc'))
        );
    }

    isVideoPage() {
        let hashMatch = true;
        let pathMatch = true;
        if (this.config.syncAllowedAtHash) {
            hashMatch = safeRegExpTest(this.config.syncAllowedAtHash, this.url.hash, 'syncAllowedAtHash');
        }
        if (this.config.syncAllowedAtPath) {
            pathMatch = safeRegExpTest(this.config.syncAllowedAtPath, this.url.pathname, 'syncAllowedAtPath');
        }
        return hashMatch && pathMatch;
    }
}

export function injectPageScript(pageScript: string) {
    const script = document.createElement('script');
    script.src = browser.runtime.getURL(pageScript as PublicPath);
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
    return script;
}

export const settingsPageConfigs: { [K in keyof PageSettings]: SettingsFormPageConfig } = Object.fromEntries(
    pagesConfig.pages.map((config) => {
        const settingsFormPageConfig: SettingsFormPageConfig = {
            hostRegex: config.host,
            syncAllowedAtPath: config.syncAllowedAtPath,
            syncAllowedAtHash: config.syncAllowedAtHash,
            searchShadowRootsForVideoElements: config.searchShadowRootsForVideoElements,
            allowVideoElementsWithBlankSrc: config.allowVideoElementsWithBlankSrc,
            videoSrcChangesIndicateNewVideo: config.videoSrcChangesIndicateNewVideo,
            preferredVideoElementSelector: config.preferredVideoElementSelector,
            autoSyncEnabled: config.autoSync?.enabled,
            autoSyncVideoSrc: config.autoSync?.videoSrc,
            autoSyncElementId: config.autoSync?.elementId,
            ignoreVideoElementsClass: config.ignoreVideoElements?.class,
            ignoreVideoElementsSelector: config.ignoreVideoElements?.selector,
            faviconUrl: chrome.runtime.getURL(`/page-favicons/${config.key}.ico`),
        };
        return [config.key, settingsFormPageConfig];
    })
) as { [K in keyof PageSettings]: SettingsFormPageConfig };
