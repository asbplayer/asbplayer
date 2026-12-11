import { describe, expect, it } from 'vitest';
import {
    normalizeGenericPageHost,
    genericPageConfigForHost,
    removeGenericPageConfigForHost,
    setGenericPageConfigForHost,
    setGenericSubtitleParserOptionsForHost,
} from '@project/common/global-state/generic-pages';
import { InMemoryGlobalStateProvider } from '@project/common/global-state/global-state-test-utils';

describe('normalizeGenericPageHost', () => {
    it.each([
        ['example.com', 'example.com'],
        ['  Example.COM  ', 'example.com'],
        ['sub.domain.co.jp:8443', 'sub.domain.co.jp:8443'],
        ['localhost', 'localhost'],
        ['localhost:8080', 'localhost:8080'],
        ['127.0.0.1:8096', '127.0.0.1:8096'],
        ['[::1]:8080', '[::1]:8080'],
        ['[::1]', '[::1]'],
        ['mediaserver:8096', 'mediaserver:8096'],
        ['example.com:80', 'example.com'],
        ['example.com:443', 'example.com'],
        ['[::1]:443', '[::1]'],
        ['example.com/', 'example.com'],
        ['例え.jp', 'xn--r8jz45g.jp'],
    ])('normalizes valid host %s to %s', (input, expected) => {
        expect(normalizeGenericPageHost(input)).toBe(expected);
    });

    it.each([
        '',
        '   ',
        'https://example.com',
        'http://example.com/watch',
        'example.com/watch',
        'example.com?v=1',
        'example.com#hash',
        'user@example.com',
        'example .com',
        'example.com:99999',
        'example.com:abc',
        '.example.com',
        'example.com.',
        'example..com',
        'justaword',
        'justaword:80',
        'justaword:443',
        '*.example.com',
        '(www\\.)?example\\.com',
    ])('rejects invalid host %j', (input) => {
        expect(normalizeGenericPageHost(input)).toBeUndefined();
    });
});

describe('generic page state helpers', () => {
    it('returns off for an absent host', async () => {
        const globalState = new InMemoryGlobalStateProvider();

        expect(await genericPageConfigForHost(globalState, 'example.com')).toEqual({
            parse: 'off',
        });
    });

    it('stores the parse type for each host', async () => {
        const globalState = new InMemoryGlobalStateProvider();
        await globalState.set({
            genericSubtitleParser: {
                pages: { 'second.example': { parse: 'base' } },
            },
        });

        await setGenericSubtitleParserOptionsForHost(globalState, 'first.example', 'aggressive');
        await setGenericSubtitleParserOptionsForHost(globalState, 'first.example', 'aggressive');

        expect(await genericPageConfigForHost(globalState, 'first.example')).toEqual({
            parse: 'aggressive',
        });
        expect((await globalState.get(['genericSubtitleParser'])).genericSubtitleParser).toEqual({
            pages: {
                'first.example': { parse: 'aggressive' },
                'second.example': { parse: 'base' },
            },
        });
    });

    it('replaces the previous parse type while preserving other page config fields', async () => {
        const globalState = new InMemoryGlobalStateProvider();

        await setGenericPageConfigForHost(globalState, 'example.com', {
            parse: 'aggressive',
            searchShadowRootsForVideoElements: true,
            autoSyncEnabled: true,
            autoSyncElementId: 'player',
            ignoreVideoElementsSelector: '.preview',
        });
        await setGenericSubtitleParserOptionsForHost(globalState, 'example.com', 'off');

        expect(await genericPageConfigForHost(globalState, 'example.com')).toEqual({
            parse: 'off',
            searchShadowRootsForVideoElements: true,
            autoSyncEnabled: true,
            autoSyncElementId: 'player',
            ignoreVideoElementsSelector: '.preview',
        });
    });

    it('removes a configured host', async () => {
        const globalState = new InMemoryGlobalStateProvider();

        await setGenericPageConfigForHost(globalState, 'example.com', {
            parse: 'base',
            allowVideoElementsWithBlankSrc: true,
        });
        await removeGenericPageConfigForHost(globalState, 'example.com');

        expect((await globalState.get(['genericSubtitleParser'])).genericSubtitleParser.pages).toEqual({});
    });
});
