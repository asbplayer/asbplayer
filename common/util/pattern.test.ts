import { expect, it } from 'vitest';
import { isValidCssSelector, isValidRegExp, parseRegExp } from '@project/common/util/pattern';

it('parses valid regexes and rejects invalid ones', () => {
    expect(parseRegExp('^/watch/\\d+$')?.test('/watch/12')).toBe(true);
    expect(parseRegExp('[unclosed')).toBeUndefined();
    expect(isValidRegExp('')).toBe(true);
    expect(isValidRegExp('[unclosed')).toBe(false);
});

it('validates CSS selectors', () => {
    expect(isValidCssSelector('')).toBe(true);
    expect(isValidCssSelector('#player video.main')).toBe(true);
    expect(isValidCssSelector('video[=invalid]')).toBe(false);
    expect(isValidCssSelector('div..foo')).toBe(false);
});
