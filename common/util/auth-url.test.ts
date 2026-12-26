import { describe, expect, it } from 'vitest';
import { authPageUrl } from '@project/common/util/auth-url';

describe('authPageUrl', () => {
    it('builds the client auth page and preserves path prefixes', () => {
        expect(authPageUrl('https://app.example')).toBe('https://app.example/auth');
        expect(authPageUrl('https://app.example/asbplayer/')).toBe('https://app.example/asbplayer/auth');
    });

    it('marks the page when launched for extension sign-in', () => {
        expect(authPageUrl('https://app.example/', { extensionLogin: true })).toBe(
            'https://app.example/auth?auth_flow=extension'
        );
    });

    it('rejects an empty app URL', () => {
        expect(() => authPageUrl('  ')).toThrow('App URL is not configured');
    });
});
