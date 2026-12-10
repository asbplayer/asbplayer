import { matchingBuiltInPageKey, pageMetadata } from '.';
import { expect, it } from 'vitest';

it('page csp rule ids are distinct', () => {
    const seenRuleIds: { [ruleId: number]: boolean } = {};
    for (const metadata of Object.values(pageMetadata)) {
        expect(!(metadata.disableCspRuleId in seenRuleIds));
        seenRuleIds[metadata.disableCspRuleId] = true;
    }
});

it('matches built-in pages by host regex or additional hosts', () => {
    const pageConfigs = {
        netflix: { hostRegex: 'www\\.netflix\\.com' },
        plex: { hostRegex: '(plex.*)|(:32400$)' },
        twitch: { hostRegex: 'www\\.twitch\\.tv' },
        broken: { hostRegex: '[unclosed' },
    };

    expect(matchingBuiltInPageKey('www.netflix.com', pageConfigs)).toBe('netflix');
    expect(matchingBuiltInPageKey('www.twitch.tv', pageConfigs)).toBe('twitch');
    expect(
        matchingBuiltInPageKey('media.home.arpa', pageConfigs, {
            plex: { additionalHosts: ['media.home.arpa'] },
        })
    ).toBe('plex');
    expect(matchingBuiltInPageKey('unsupported.example', pageConfigs)).toBeUndefined();
});
