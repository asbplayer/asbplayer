import {
    areSubtitleModelsEqual,
    areTokenizationsEqual,
    adjacentSubtitle,
    arrayEquals,
    setsEqual,
    AsyncSemaphore,
    autoCopySubtitleText,
    buildSubtitleTracks,
    clamp,
    compareSubtitlesForDisplay,
    computeStyles,
    computeStyleString,
    download,
    enabledSubtitlesInDisplayOrder,
    ensureStoragePersisted,
    extractText,
    filterAsync,
    formatAsSigned,
    formatAsSignedMs,
    formatSubtitlesForClipboard,
    fromBatches,
    getContiguousReading,
    getCurrentTimeString,
    getKanaMoras,
    hex2ToPercent,
    hexToRgb,
    humanReadableTime,
    imageSubtitleHtml,
    mapSubtitlesForDisplay,
    inBatches,
    isKanaOnly,
    isKanaMoraPitchHigh,
    isAttachedParticlePitchHigh,
    isKatakanaOnly,
    isNumeric,
    iterateOverStringInBlocks,
    joinSubtitles,
    keysAreEqual,
    localizeDateTime,
    mapAsync,
    mockSurroundingSubtitles,
    normalizeFinite,
    normalizeForSearch,
    normalizeNonNegative,
    normalizeNonPositive,
    normalizedLookupTerms,
    percentToHex2,
    readableCharacterCount,
    removeSubtitleHtml,
    seekWithNudge,
    sourceString,
    subtitleIntersectsTimeInterval,
    subtitleTimestampWithDelay,
    surroundingSubtitles,
    surroundingSubtitlesAroundInterval,
    timeDurationDisplay,
    clampMediaTimestamp,
} from '@project/common/util';
import { compareField, fieldsEqual } from '@project/common/util/field-comparison';
import type { FieldComparators } from '@project/common/util/field-comparison';
import type { TextSubtitleSettings } from '@project/common/settings';
import { calculateAutoCopyableTracksValue, calculateSeekableTracksValue } from '@project/common/settings';
import type { Progress } from '@project/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function subtitle(text: string, start: number, end: number, track = 0, index = 0) {
    return { text, start, end, originalStart: start, originalEnd: end, track, index };
}

function textSubtitleSettings(overrides: Partial<TextSubtitleSettings> = {}): TextSubtitleSettings {
    return {
        subtitleColor: '#FFFFFF',
        subtitleSize: 32,
        subtitleThickness: 700,
        subtitleOutlineThickness: 0,
        subtitleOutlineColor: '#000000',
        subtitleShadowThickness: 0,
        subtitleShadowColor: '#111111',
        subtitleBackgroundOpacity: 0,
        subtitleBackgroundColor: '#000000',
        subtitleFontFamily: '',
        subtitleCustomStyles: [],
        subtitleBlur: false,
        subtitleAlignment: 'bottom',
        ...overrides,
    };
}

describe('removeSubtitleHtml', () => {
    it('removes presentation markup while preserving and decoding its text', () => {
        expect(removeSubtitleHtml('<b>foo</b> &amp;<br class="line"> <i>bar</i>')).toBe('foo &\n bar');
    });

    it('removes ruby readings and fallback text while preserving the base text', () => {
        expect(removeSubtitleHtml('<ruby><b>漢</b><rp>(</rp><rt>かん</rt><rp>)</rp></ruby><i>字')).toBe('漢字');
    });
});

describe('imageSubtitleHtml', () => {
    const image = {
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        screen: { width: 1920, height: 1080 },
        image: { width: 300, height: 50 },
    };

    it.each([
        [1, '0.15625'],
        [2, '0.3125'],
    ])('centers image subtitles in normal subtitle flow at scale %s', (scale, ratio) => {
        const container = document.createElement('div');
        container.innerHTML = imageSubtitleHtml(image, {
            scale,
            track: 1,
            className: 'blurred',
        });
        const element = container.firstElementChild as HTMLElement;
        expect(element.getAttribute('style')).toContain(`width:calc(var(--asb-video-width) * ${ratio})`);
        expect(element.style.margin).toBe('auto');
        expect(element.style.position).toBe('');
        expect(element.dataset.track).toBe('1');
        expect(element.className).toBe('blurred');
        expect(element.querySelector('img')?.src).toBe(image.dataUrl);
    });
});

describe('formatSubtitlesForClipboard', () => {
    it('returns an empty string for 0 cues or only whitespace cues', () => {
        expect(formatSubtitlesForClipboard([])).toBe('');
        expect(formatSubtitlesForClipboard([subtitle('  ', 0, 1000, 0, 0), subtitle('<br>', 0, 1000, 1, 1)])).toBe('');
    });

    it('groups cues in track slot order with single newlines within a track and blank lines between tracks', () => {
        expect(formatSubtitlesForClipboard([subtitle('  Only cue \n', 0, 1000, 0, 0)])).toBe('Only cue');

        const cues = [
            subtitle(' \nTrack 3  ', 0, 1000, 2, 0),
            subtitle('  Track 1 second\t', 0, 1000, 0, 2),
            subtitle('   ', 0, 1000, 1, 0),
            {
                ...subtitle('<span>Annotated</span>', 0, 1000, 0, 1),
                originalText: ' <ruby>字幕<rt>じまく</rt></ruby> ',
            },
        ];
        expect(formatSubtitlesForClipboard(cues)).toBe('字幕\nTrack 1 second\n\nTrack 3');
    });
});

describe('autoCopySubtitleText', () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

    afterEach(() => {
        if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
        else Reflect.deleteProperty(navigator, 'clipboard');
    });

    it('filters to auto-copyable tracks and prefers the background clipboard writer', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        const backgroundWrite = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        const cues = [
            subtitle('Track 1', 0, 1000, 0, 0),
            subtitle('Track 2 skipped', 0, 1000, 1, 0),
            subtitle('Track 3', 0, 1000, 2, 0),
        ];
        const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

        expect(autoCopySubtitleText(cues, calculateAutoCopyableTracksValue([1]), backgroundWrite)).toBe(true);
        await flush();
        expect(backgroundWrite).toHaveBeenLastCalledWith('Track 2 skipped');
        expect(writeText).not.toHaveBeenCalled();

        backgroundWrite.mockClear();
        expect(autoCopySubtitleText(cues, calculateAutoCopyableTracksValue([0, 2]), backgroundWrite)).toBe(true);
        await flush();
        expect(backgroundWrite).toHaveBeenLastCalledWith('Track 1\n\nTrack 3');

        backgroundWrite.mockClear();
        expect(autoCopySubtitleText(cues, calculateAutoCopyableTracksValue([3]), backgroundWrite)).toBe(false);
        await flush();
        expect(backgroundWrite).not.toHaveBeenCalled();
    });
});

describe('readableCharacterCount', () => {
    it('excludes whitespace and invisible formatting controls', () => {
        expect(readableCharacterCount('')).toBe(0);
        expect(readableCharacterCount('  foo\n\tbar&nbsp;\u200b\u202a\u202c')).toBe(6);
    });

    it('counts canonically equivalent text and combined emoji as grapheme clusters', () => {
        expect(readableCharacterCount('e\u0301')).toBe(1);
        expect(readableCharacterCount('é')).toBe(1);
        expect(readableCharacterCount('👨‍👩‍👧‍👦👍🏽')).toBe(2);
    });

    it('counts visible punctuation but excludes markup and ruby annotations', () => {
        expect(readableCharacterCount('<b>Hi!</b>&amp;<ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp></ruby>')).toBe(5);
    });
});

describe('numeric normalization', () => {
    it('normalizes non-finite values to zero', () => {
        expect(normalizeFinite(Number.NaN)).toBe(0);
        expect(normalizeFinite(Number.POSITIVE_INFINITY)).toBe(0);
        expect(normalizeFinite(Number.NaN, -5)).toBe(-5);
        expect(normalizeFinite(-5)).toBe(-5);
    });

    it('normalizes values to the non-negative range', () => {
        expect(normalizeNonNegative(-5)).toBe(0);
        expect(normalizeNonNegative(Number.NaN)).toBe(0);
        expect(normalizeNonNegative(5)).toBe(5);
    });

    it('normalizes values to the non-positive range', () => {
        expect(normalizeNonPositive(5)).toBe(0);
        expect(normalizeNonPositive(Number.NaN)).toBe(0);
        expect(normalizeNonPositive(-5)).toBe(-5);
    });

    it('clamps values to a bounded range', () => {
        expect(clamp(-1, 0, 10)).toBe(0);
        expect(clamp(5, 0, 10)).toBe(5);
        expect(clamp(11, 0, 10)).toBe(10);
    });
});

describe('setsEqual', () => {
    it('handles undefined, same-reference, empty, equal, and unequal sets', () => {
        const set = new Set([1, 2]);
        expect(setsEqual(undefined, undefined)).toBe(true);
        expect(setsEqual(set, set)).toBe(true);
        expect(setsEqual(set, undefined)).toBe(false);
        expect(setsEqual(undefined, set)).toBe(false);
        expect(setsEqual(new Set(), new Set())).toBe(true);
        expect(setsEqual(new Set([1, 2]), new Set([2, 1]))).toBe(true);
        expect(setsEqual(new Set([1, 2]), new Set([1, 3]))).toBe(false);
        expect(setsEqual(new Set([1]), new Set([1, 2]))).toBe(false);
    });
});

describe('arrayEquals', () => {
    it('returns true for 0 items', () => {
        expect(arrayEquals([], [])).toBe(true);
    });

    it('returns true for 1 equal item and false for mismatched lengths', () => {
        expect(arrayEquals([1], [1])).toBe(true);
        expect(arrayEquals([1], [1, 2])).toBe(false);
    });

    it('supports custom comparators for 2 items', () => {
        expect(
            arrayEquals(
                [{ value: 1 }, { value: 2 }],
                [{ value: 1 }, { value: 2 }],
                (lhs, rhs) => lhs.value === rhs.value
            )
        ).toBe(true);
        expect(
            arrayEquals(
                [{ value: 1 }, { value: 2 }],
                [{ value: 1 }, { value: 3 }],
                (lhs, rhs) => lhs.value === rhs.value
            )
        ).toBe(false);
    });
});

describe('keysAreEqual', () => {
    it('treats 0-key objects as equal', () => {
        expect(keysAreEqual({}, {})).toBe(true);
    });

    it('returns true for 1 matching key even when values differ', () => {
        expect(keysAreEqual({ a: 1 }, { a: undefined })).toBe(true);
    });

    it('returns false when one side has an extra key', () => {
        expect(keysAreEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
        expect(keysAreEqual({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    });

    it('compares all keys for 2-key objects', () => {
        expect(keysAreEqual({ a: 1, b: 2 }, { a: 3, b: 4 })).toBe(true);
        expect(keysAreEqual({ a: 1, b: 2 }, { a: 3, c: 4 })).toBe(false);
    });

    it('compares own keys without counting inherited prototype keys', () => {
        const objectWithInheritedKey = Object.create({ inherited: 1 });
        objectWithInheritedKey.a = 1;

        expect(keysAreEqual(objectWithInheritedKey, { a: 2 })).toBe(true);
        expect(keysAreEqual(objectWithInheritedKey, { a: 2, inherited: 3 })).toBe(false);
    });
});

describe('lookup and pitch helpers', () => {
    it('normalizes, expands, and deduplicates lookup terms while dropping empty values', () => {
        expect(normalizedLookupTerms('Café', 'cafe', null, undefined, '')).toEqual(['café', 'cafe']);
    });

    it('groups small kana into moras and evaluates numeric and explicit pitch patterns', () => {
        expect(getKanaMoras('きょう')).toEqual(['きょ', 'う']);
        expect(getKanaMoras('か\u3099')).toEqual(['が']);
        expect(isKanaMoraPitchHigh(0, 0)).toBe(false);
        expect(isKanaMoraPitchHigh(1, 0)).toBe(true);
        expect(isKanaMoraPitchHigh(1, 2)).toBe(true);
        expect(isKanaMoraPitchHigh(2, 'LHL')).toBe(false);
    });

    it('derives attached-particle pitch and rejects invalid candidates or context', () => {
        expect(isAttachedParticlePitchHigh('は', { prevMoras: ['に', 'ほ', 'ん'], prevPitchAccent: 0 })).toBe(true);
        expect(isAttachedParticlePitchHigh('は', { prevMoras: ['に', 'ほ', 'ん'], prevPitchAccent: 'LHH' })).toBe(true);
        expect(isAttachedParticlePitchHigh('word', { prevMoras: ['に'], prevPitchAccent: 0 })).toBeNull();
        expect(isAttachedParticlePitchHigh('は', {})).toBeNull();
    });

    it('builds sorted subtitle tracks once per used track and tolerates missing filenames', () => {
        expect(buildSubtitleTracks([{ track: 2 }, { track: 0 }, { track: 2 }], ['first.ass'])).toEqual([
            { trackNumber: 0, fileName: 'first.ass' },
            { trackNumber: 2, fileName: '' },
        ]);
    });
});

describe('humanReadableTime', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('formats localized dates with hour, minute, and second fields', () => {
        expect(localizeDateTime(Date.UTC(2026, 0, 1, 13, 2, 3), { locales: 'en-US', timeZone: 'UTC' })).toBe(
            '01:02:03 PM'
        );
    });

    it('formats localized dates with milliseconds when requested', () => {
        expect(
            localizeDateTime(Date.UTC(2026, 0, 1, 13, 2, 3, 123), {
                locales: 'en-US',
                timeZone: 'UTC',
                includeMilliseconds: true,
            })
        ).toBe('01:02:03.123 PM');
    });

    it('formats localized dates in 24-hour time when requested', () => {
        expect(
            localizeDateTime(Date.UTC(2026, 0, 1, 13, 2, 3, 123), {
                locales: 'en-US',
                timeZone: 'UTC',
                hour12: false,
                includeMilliseconds: true,
            })
        ).toBe('13:02:03.123');
    });

    it('includes the date in the requested time zone', () => {
        expect(
            localizeDateTime(Date.UTC(2026, 0, 1, 0, 30, 0, 123), {
                locales: 'en-US',
                timeZone: 'America/New_York',
                hour12: false,
                includeMilliseconds: true,
                includeDate: true,
            })
        ).toBe('12/31/2025 19:30:00.123');
    });

    it('formats 0 milliseconds', () => {
        expect(humanReadableTime(0)).toBe('0m00s');
    });

    it('formats nearest tenths for sub-minute timestamps', () => {
        expect(humanReadableTime(8250, true)).toBe('0m8.3s');
    });

    it('formats fully padded timestamps with hours', () => {
        expect(humanReadableTime(3_661_000, false, true)).toBe('01h01m01s');
        expect(humanReadableTime(3_668_200, true, true)).toBe('01h01m08.2s');
    });

    it('carries minute and hour boundaries with integer formatting', () => {
        expect(humanReadableTime(60_000)).toBe('1m00s');
        expect(humanReadableTime(3_600_000)).toBe('1h00m00s');
    });

    it('formats the current timestamp with date and clock components', () => {
        vi.useFakeTimers().setSystemTime(new Date(2026, 4, 1, 2, 3, 4));

        expect(getCurrentTimeString()).toBe('2026-5-1-2-3-4');
    });
});

describe('formatAsSigned', () => {
    it('adds a plus sign to non-negative values and preserves negative values', () => {
        expect(formatAsSigned(0)).toBe('+0');
        expect(formatAsSigned(1.5)).toBe('+1.5');
        expect(formatAsSigned(-1.5)).toBe('-1.5');
    });

    it('supports fixed decimal formatting', () => {
        expect(formatAsSigned(1.5, 2)).toBe('+1.50');
        expect(formatAsSigned(-1.5, 2)).toBe('-1.50');
    });
});

describe('formatAsSignedMs', () => {
    it('formats milliseconds with a sign and unit', () => {
        expect(formatAsSignedMs(100)).toBe('+100 ms');
        expect(formatAsSignedMs(-100)).toBe('-100 ms');
    });
});

describe('download', () => {
    it('downloads a sanitized filename and cleans up the temporary object URL and element', () => {
        const blob = new Blob(['content'], { type: 'text/plain' });
        const originalCreateObjectURL = window.URL.createObjectURL;
        const originalRevokeObjectURL = window.URL.revokeObjectURL;
        const createdBlobs: Blob[] = [];
        const revokedUrls: string[] = [];
        let clickedAnchor: HTMLAnchorElement | undefined;
        const onClick = (event: Event) => {
            event.preventDefault();
            clickedAnchor = event.target as HTMLAnchorElement;
        };
        document.addEventListener('click', onClick);
        Object.defineProperty(window.URL, 'createObjectURL', {
            configurable: true,
            value: (value: Blob) => {
                createdBlobs.push(value);
                return 'blob:test-url';
            },
        });
        Object.defineProperty(window.URL, 'revokeObjectURL', {
            configurable: true,
            value: (value: string) => revokedUrls.push(value),
        });

        try {
            download(blob, '../bad:name?.txt');
        } finally {
            document.removeEventListener('click', onClick);
            Object.defineProperty(window.URL, 'createObjectURL', {
                configurable: true,
                value: originalCreateObjectURL,
            });
            Object.defineProperty(window.URL, 'revokeObjectURL', {
                configurable: true,
                value: originalRevokeObjectURL,
            });
        }

        expect(createdBlobs).toEqual([blob]);
        expect(revokedUrls).toEqual(['blob:test-url']);
        expect(document.querySelectorAll('a')).toHaveLength(0);
        expect(clickedAnchor).toMatchObject({ download: '..badname.txt', href: 'blob:test-url' });
    });
});

describe('timeDurationDisplay', () => {
    it.each([
        { timestamp: 1, length: 100, expected: '00:00.001' },
        { timestamp: 50, length: 100, expected: '00:00.050' },
        { timestamp: 99, length: 99, expected: '00:00.099' },
        { timestamp: 999, length: 1000, expected: '00:00.999' },
        { timestamp: 1250, length: 1250, expected: '00:01.250' },
    ])('zero-pads millisecond precision for $timestamp ms', ({ timestamp, length, expected }) => {
        expect(timeDurationDisplay(timestamp, length, true)).toBe(expected);
    });

    it('can omit milliseconds and display hour-long durations', () => {
        expect(timeDurationDisplay(3_661_250, 4_000_000, false)).toEqual('01:01:01');
    });

    it('displays negative timestamps with a leading minus sign', () => {
        expect(timeDurationDisplay(-1250, 1250, true)).toEqual('-00:01.250');
        expect(timeDurationDisplay(-1250, 1250, false)).toEqual('-00:01');
    });

    it('displays negative timestamps with hours when the media is at least one hour long', () => {
        expect(timeDurationDisplay(-3_723_004, 3_723_004, true)).toEqual('-01:02:03.004');
    });

    it('displays negative timestamps with hours when their magnitude exceeds the adjusted media length', () => {
        expect(timeDurationDisplay(-5_400_000, 1_800_000, true)).toEqual('-01:30:00.000');
    });
});

describe('clampMediaTimestamp', () => {
    it('clamps negative media timestamps to zero', () => {
        expect(clampMediaTimestamp(-1)).toBe(0);
        expect(clampMediaTimestamp(0)).toBe(0);
        expect(clampMediaTimestamp(1)).toBe(1);
    });

    it('clamps media timestamps to an optional media length', () => {
        expect(clampMediaTimestamp(-1, 100)).toBe(0);
        expect(clampMediaTimestamp(50, 100)).toBe(50);
        expect(clampMediaTimestamp(100, 100)).toBe(100);
        expect(clampMediaTimestamp(101, 100)).toBe(100);
    });

    it('does not apply an unavailable or invalid media length', () => {
        expect(clampMediaTimestamp(100, 0)).toBe(100);
        expect(clampMediaTimestamp(100, -1)).toBe(100);
        expect(clampMediaTimestamp(100, Number.NaN)).toBe(100);
        expect(clampMediaTimestamp(100, Number.POSITIVE_INFINITY)).toBe(100);
    });
});

describe('adjacentSubtitle', () => {
    const subtitles = [
        subtitle('189', 439_560, 440_580),
        subtitle('190', 440_580, 441_360),
        subtitle('191', 441_360, 446_059),
        subtitle('192', 446_059, 448_459),
    ];

    it('returns cue 190 at the exact boundary where cue 191 starts', () => {
        expect(adjacentSubtitle(false, 441_360, subtitles, 1)?.text).toBe('190');
    });

    it('returns cue 191 at the exact boundary where cue 192 starts', () => {
        expect(adjacentSubtitle(false, 446_059, subtitles, 1)?.text).toBe('191');
    });

    it('skips an unseekable cue when selecting the previous seekable cue', () => {
        const subtitles = [
            subtitle('previous', 1_000, 2_000, 0),
            subtitle('unseekable', 3_000, 4_000, 1),
            subtitle('current', 5_000, 6_000, 0),
        ];
        const seekableTracks = calculateSeekableTracksValue([0]);

        expect(adjacentSubtitle(false, 5_500, subtitles, seekableTracks)).toEqual(subtitles[0]);
    });

    it('returns null when only unseekable cues precede the current cue', () => {
        const subtitles = [subtitle('unseekable', 3_000, 4_000, 1), subtitle('current', 5_000, 6_000, 0)];
        const seekableTracks = calculateSeekableTracksValue([0]);

        expect(adjacentSubtitle(false, 5_500, subtitles, seekableTracks)).toBeNull();
    });
});

describe('surroundingSubtitles', () => {
    it('returns 0 items when subtitles are empty', () => {
        expect(surroundingSubtitles([], 0, 0, 0)).toEqual([]);
    });

    it('returns the only subtitle for 1 item', () => {
        const subtitles = [subtitle('1', 10, 20)];
        expect(surroundingSubtitles(subtitles, 0, 0, 0)).toEqual(subtitles);
    });

    it('returns 2 items when count radius reaches the neighbor', () => {
        const subtitles = [subtitle('1', 0, 5), subtitle('2', 10, 15)];
        expect(surroundingSubtitles(subtitles, 0, 1, 0)).toEqual(subtitles);
    });

    it('uses time radius to include overlapping neighbors when count radius is 0', () => {
        const subtitles = [subtitle('1', 0, 5), subtitle('2', 4, 9), subtitle('3', 30, 35)];
        expect(surroundingSubtitles(subtitles, 1, 0, 5)).toEqual([subtitle('1', 0, 5), subtitle('2', 4, 9)]);
    });
});

describe('surroundingSubtitlesAroundInterval', () => {
    it('calculates surrounding subtitles around interval in middle when radius is 0', () => {
        const surrounding = surroundingSubtitlesAroundInterval(
            [subtitle('1', 0, 1), subtitle('2', 10, 20), subtitle('3', 25, 26), subtitle('4', 26, 30)],
            9,
            27,
            0,
            0
        );
        expect(surrounding.subtitle).toEqual(subtitle('2', 10, 20));
        expect(surrounding.surroundingSubtitles).toEqual([
            subtitle('2', 10, 20),
            subtitle('3', 25, 26),
            subtitle('4', 26, 30),
        ]);
    });

    it('calculates surrounding subtitles around interval in middle when radius is 0 and subtitles overlap', () => {
        const surrounding = surroundingSubtitlesAroundInterval(
            [subtitle('1', 0, 1), subtitle('2', 10, 20), subtitle('3', 15, 26), subtitle('4', 26, 30)],
            9,
            25,
            0,
            0
        );
        expect(surrounding.subtitle).toEqual(subtitle('2', 10, 20));
        expect(surrounding.surroundingSubtitles).toEqual([subtitle('2', 10, 20), subtitle('3', 15, 26)]);
    });

    it('returns an empty object for 0 items around an interval', () => {
        expect(surroundingSubtitlesAroundInterval([], 0, 10, 0, 0)).toEqual({});
    });

    it('returns an empty object when a single subtitle collapses both interval boundaries', () => {
        const only = subtitle('1', 10, 20);
        expect(surroundingSubtitlesAroundInterval([only], 11, 19, 0, 0)).toEqual({});
    });

    it('returns 2 items when count radius covers both interval neighbors', () => {
        const first = subtitle('1', 10, 20);
        const second = subtitle('2', 30, 40);
        expect(surroundingSubtitlesAroundInterval([first, second], 15, 35, 1, 0)).toEqual({
            surroundingSubtitles: [first, second],
            subtitle: second,
        });
    });
});

describe('mockSurroundingSubtitles', () => {
    it('returns 1 item when the subtitle already spans the whole media', () => {
        const middle = subtitle('1', 0, 100);
        expect(mockSurroundingSubtitles(middle, 100, 10)).toEqual([middle]);
    });

    it('returns 2 items with a trailing filler when only the end has space', () => {
        const middle = subtitle('1', 0, 40);
        expect(mockSurroundingSubtitles(middle, 100, 10)).toEqual([
            middle,
            {
                text: '',
                start: 40,
                end: 50,
                originalStart: 40,
                originalEnd: 50,
                track: 0,
                index: 0,
                richText: undefined,
            },
        ]);
    });

    it('returns 3 items when space exists on both sides and preserves subtitle offset', () => {
        const middle = { ...subtitle('1', 20, 30), originalStart: 10, originalEnd: 20 };
        expect(mockSurroundingSubtitles(middle, 100, 10)).toEqual([
            {
                text: '',
                start: 10,
                end: 20,
                originalStart: 0,
                originalEnd: 10,
                track: 0,
                index: 0,
                richText: undefined,
            },
            middle,
            {
                text: '',
                start: 30,
                end: 40,
                originalStart: 20,
                originalEnd: 30,
                track: 0,
                index: 0,
                richText: undefined,
            },
        ]);
    });
});

describe('subtitleTimestampWithDelay', () => {
    it('computes subtitle timestamp with delay and clamps to subtitle interval', () => {
        const sample = subtitle('text', 1000, 2000);

        expect(subtitleTimestampWithDelay(sample, 300)).toBe(1300);
        expect(subtitleTimestampWithDelay(sample, 1500)).toBe(2000);
        expect(subtitleTimestampWithDelay(sample, -300)).toBe(1700);
        expect(subtitleTimestampWithDelay(sample, -1500)).toBe(1000);
    });

    it('computes subtitle timestamp correctly for reversed intervals and zero-length subtitles', () => {
        expect(subtitleTimestampWithDelay(subtitle('text', 2000, 1000), 300)).toBe(1300);
        expect(subtitleTimestampWithDelay(subtitle('text', 1500, 1500), 999)).toBe(1500);
    });
});

describe('subtitleIntersectsTimeInterval', () => {
    it('returns false for 0-length subtitles', () => {
        expect(subtitleIntersectsTimeInterval(subtitle('1', 10, 10), [0, 100])).toBe(false);
    });

    it('returns true when overlap is exactly half of the subtitle length', () => {
        expect(subtitleIntersectsTimeInterval(subtitle('1', 10, 20), [0, 15])).toBe(true);
    });

    it('returns false when overlap is less than half of the subtitle length', () => {
        expect(subtitleIntersectsTimeInterval(subtitle('1', 10, 20), [0, 14])).toBe(false);
    });
});

describe('joinSubtitles', () => {
    it('returns an empty string for 0 items', () => {
        expect(joinSubtitles([])).toBe('');
    });

    it('joins 1 and 2 non-empty subtitles while filtering whitespace-only text', () => {
        expect(joinSubtitles([subtitle('one', 0, 1)])).toBe('one');
        expect(joinSubtitles([subtitle('one', 0, 1), subtitle('two', 1, 2)])).toBe('one\ntwo');
        expect(joinSubtitles([subtitle('one', 0, 1), subtitle('   ', 1, 2), subtitle('two', 2, 3)])).toBe('one\ntwo');
    });
});

describe('extractText', () => {
    it('returns the subtitle text when surrounding subtitles are empty', () => {
        const current = subtitle('current', 10, 20);
        expect(extractText(current, [])).toBe('current');
    });

    it('extracts 1 matching subtitle and filters by track when requested', () => {
        const current = subtitle('current', 10, 20, 0);
        const surrounding = [subtitle('track0', 10, 20, 0), subtitle('track1', 10, 20, 1)];
        expect(extractText(current, surrounding, 0)).toBe('track0');
        expect(extractText(current, surrounding, 1)).toBe('track1');
    });

    it('extracts 2 overlapping subtitles and excludes non-intersecting ones', () => {
        const current = subtitle('current', 10, 20);
        const surrounding = [subtitle('one', 5, 15), subtitle('two', 15, 25), subtitle('three', 30, 40)];
        expect(extractText(current, surrounding)).toBe('one\ntwo');
    });
});

describe('computeStyles and computeStyleString', () => {
    it('returns base styles when optional decorations are disabled', () => {
        const settings = textSubtitleSettings();

        expect(computeStyles(settings)).toEqual({
            color: '#FFFFFF',
            fontSize: '32px',
            fontWeight: '700',
            WebkitTextStroke: '0 transparent',
            textShadow: 'none',
        });
        expect(computeStyleString(settings)).toContain('-webkit-text-stroke: 0 transparent !important');
        expect(computeStyleString(settings)).toContain('text-shadow: none !important');
    });

    it('applies outline, shadow, background, font family, and custom styles while ignoring numeric keys', () => {
        const styles = computeStyles(
            textSubtitleSettings({
                subtitleOutlineThickness: 2,
                subtitleShadowThickness: 3,
                subtitleBackgroundOpacity: 0.5,
                subtitleBackgroundColor: '#112233',
                subtitleFontFamily: 'Noto Sans JP',
                subtitleCustomStyles: [
                    { key: 'webkitTextFillColor', value: '#ABCDEF' },
                    { key: 'letterSpacing', value: '0.1em' },
                    { key: '0', value: 'invalid' },
                ],
            })
        );

        expect(styles).toEqual({
            color: '#FFFFFF',
            fontSize: '32px',
            fontWeight: '700',
            WebkitTextStroke: '#000000 2px',
            paintOrder: 'stroke fill',
            textShadow: '0 0 3px #111111, 0 0 3px #111111, 0 0 3px #111111, 0 0 3px #111111',
            backgroundColor: 'rgba(17, 34, 51, 0.5)',
            fontFamily: "'Noto Sans JP'",
            WebkitTextFillColor: '#ABCDEF',
            letterSpacing: '0.1em',
        });
    });

    it('builds a kebab-cased style string with important declarations', () => {
        const styleString = computeStyleString(
            textSubtitleSettings({
                subtitleOutlineThickness: 1,
                subtitleCustomStyles: [
                    { key: 'webkitTextFillColor', value: '#ABCDEF' },
                    { key: 'letterSpacing', value: '0.1em' },
                ],
            })
        );

        expect(styleString).toContain('color: #FFFFFF !important');
        expect(styleString).toContain('-webkit-text-stroke: #000000 1px !important');
        expect(styleString).toContain('-webkit-text-fill-color: #ABCDEF !important');
        expect(styleString).toContain('letter-spacing: 0.1em !important');
    });
});

describe('kana detection and normalization', () => {
    it('detects kana-only strings after NFC normalization', () => {
        expect(isKanaOnly('かな')).toBe(true);
        expect(isKanaOnly('ガ')).toBe(true);
        expect(isKanaOnly('仮名')).toBe(false);
        expect(isKanaOnly('')).toBe(false);
    });

    it('detects katakana-only strings and rejects hiragana and latin text', () => {
        expect(isKatakanaOnly('カタカナ')).toBe(true);
        expect(isKatakanaOnly('ガ')).toBe(true);
        expect(isKatakanaOnly('かな')).toBe(false);
        expect(isKatakanaOnly('abc')).toBe(false);
    });

    it('normalizes text for search across accent and ligature variants', () => {
        expect(normalizeForSearch('Crème Brûlée')).toBe('Creme Brulee');
        expect(normalizeForSearch('straße STRAẞE æ Æ œ Œ ø Ø đ Đ ł Ł')).toBe('strasse STRASSE ae AE oe OE o O d D l L');
    });

    it('normalizes decomposed input, preserves plain text, and is idempotent', () => {
        expect(normalizeForSearch('Cafe\u0301')).toBe('Cafe');
        expect(normalizeForSearch('plain ASCII 123')).toBe('plain ASCII 123');
        expect(normalizeForSearch(normalizeForSearch('Crème straße'))).toBe('Creme strasse');
    });

    it('removes combining marks without otherwise transliterating non-Latin text', () => {
        expect(normalizeForSearch('かな カナ 漢字')).toBe('かな カナ 漢字');
        expect(normalizeForSearch('क़')).toBe('क');
    });
});

describe('isNumeric', () => {
    it('returns true for integer, decimal, negative, and empty strings', () => {
        // Number('') === 0, so the implementation treats '' as numeric — pin this invariant
        expect(isNumeric('0')).toBe(true);
        expect(isNumeric('1')).toBe(true);
        expect(isNumeric('-1')).toBe(true);
        expect(isNumeric('1.5')).toBe(true);
        expect(isNumeric('')).toBe(true);
    });

    it('returns false for non-numeric strings used as style keys', () => {
        expect(isNumeric('a')).toBe(false);
        expect(isNumeric('letterSpacing')).toBe(false);
        expect(isNumeric('NaN')).toBe(false);
    });
});

describe('color and source helpers', () => {
    it('parses hex colors and falls back to white on invalid input', () => {
        expect(hexToRgb('#112233')).toEqual({ r: 17, g: 34, b: 51 });
        expect(hexToRgb('invalid')).toEqual({ r: 255, g: 255, b: 255 });
    });

    it('converts alpha hex values to percents and back with clamping', () => {
        expect(hex2ToPercent('#00')).toBe(0);
        expect(hex2ToPercent('#FF')).toBe(1);
        expect(hex2ToPercent('invalid')).toBe(1);
        expect(percentToHex2(0)).toBe('00');
        expect(percentToHex2(0.5)).toBe('80');
        expect(percentToHex2(1.5)).toBe('FF');
    });

    it('omits the timestamp from source strings when the timestamp is 0', () => {
        expect(sourceString('episode.ass', 0)).toBe('episode.ass');
        expect(sourceString('episode.ass', 8_250)).toBe('episode.ass (00h00m08.3s)');
    });
});

describe('seekWithNudge', () => {
    it('returns the exact target timestamp when the media lands on it', () => {
        const media = { currentTime: 0, duration: 100 } as HTMLMediaElement;
        expect(seekWithNudge(media, 5)).toBe(5);
    });

    it('nudges forward when the media lands short', () => {
        let storedTime = 0;
        let writes = 0;
        const media = {
            duration: 10,
            get currentTime() {
                return storedTime;
            },
            set currentTime(value: number) {
                writes += 1;
                storedTime = writes === 1 ? 4.995 : value;
            },
        } as HTMLMediaElement;

        expect(seekWithNudge(media, 6)).toBeCloseTo(5.005, 5);
    });

    it('caps a forward nudge at the media duration', () => {
        let storedTime = 0;
        let writes = 0;
        const media = {
            duration: 10,
            get currentTime() {
                return storedTime;
            },
            set currentTime(value: number) {
                writes += 1;
                storedTime = writes === 1 ? 9.995 : value;
            },
        } as HTMLMediaElement;

        expect(seekWithNudge(media, 10)).toBe(10);
    });

    it('clamps negative seeks before updating the media element', () => {
        const media = { currentTime: 10, duration: 100 } as HTMLMediaElement;

        expect(seekWithNudge(media, -1)).toBe(0);
        expect(media.currentTime).toBe(0);
    });

    it('clamps seeks past the media duration before updating the media element', () => {
        const media = { currentTime: 10, duration: 100 } as HTMLMediaElement;

        expect(seekWithNudge(media, 101)).toBe(100);
        expect(media.currentTime).toBe(100);
    });

    it('uses a minimal nudge for Chrome microsecond truncation without jumping +10 ms', () => {
        let storedTime = 0;
        const media = {
            duration: 200,
            get currentTime() {
                return storedTime;
            },
            set currentTime(value: number) {
                storedTime = Math.trunc(value * 1e6) / 1e6;
            },
        } as HTMLMediaElement;

        const barTarget = 24.44396557894737;
        const barActual = seekWithNudge(media, barTarget);
        expect(barActual).toBeGreaterThanOrEqual(barTarget);
        expect(barActual - barTarget).toBeLessThan(0.0001);

        const subtitleTarget = 1.001;
        const subtitleActual = seekWithNudge(media, subtitleTarget);
        expect(subtitleActual).toBeGreaterThanOrEqual(subtitleTarget);
        expect(subtitleActual - subtitleTarget).toBeLessThan(0.0001);
    });

    it('falls back to a 10 ms nudge when a coarse-grid media element snaps back a small nudge', () => {
        let storedTime = 0;
        const media = {
            duration: 100,
            get currentTime() {
                return storedTime;
            },
            set currentTime(value: number) {
                storedTime = Math.floor(value * 100) / 100;
            },
        } as HTMLMediaElement;

        expect(seekWithNudge(media, 10.0001)).toBe(10.01);
    });
});

describe('batch helpers', () => {
    it('inBatches handles 0, 1, and 2 items in order and reports progress', async () => {
        const seen: number[][] = [];
        const progress: Array<{ current: number; total: number }> = [];

        await inBatches([], async (batch) => {
            seen.push(batch);
        });
        await inBatches(
            [1],
            async (batch) => {
                seen.push(batch);
            },
            { batchSize: 1 }
        );
        await inBatches(
            [1, 2],
            async (batch) => {
                seen.push(batch);
            },
            {
                batchSize: 0,
                statusUpdates: async ({ current, total }) => {
                    progress.push({ current, total });
                },
            }
        );

        expect(seen).toEqual([[1], [1], [2]]);
        expect(progress).toEqual([
            { current: 1, total: 2 },
            { current: 2, total: 2 },
        ]);
    });

    it('fromBatches handles 0, 1, and 2 items while flattening results in order', async () => {
        expect(await fromBatches([], async (batch) => batch.map(String), { batchSize: 2 })).toEqual([]);
        expect(await fromBatches([1], async (batch) => batch.map(String), { batchSize: 1 })).toEqual(['1']);
        expect(await fromBatches([1, 2], async (batch) => batch.map((value) => value * 10), { batchSize: 1 })).toEqual([
            10, 20,
        ]);
    });

    it('mapAsync preserves input order for 0, 1, and 2 items', async () => {
        expect(await mapAsync([], async (value: number) => value, { batchSize: 2 })).toEqual([]);
        expect(await mapAsync([1], async (value) => value + 1, { batchSize: 1 })).toEqual([2]);
        expect(
            await mapAsync(
                [1, 2],
                async (value) => {
                    await Promise.resolve();
                    return value * 2;
                },
                { batchSize: 2 }
            )
        ).toEqual([2, 4]);
    });

    it('filterAsync preserves input order while filtering through async batches', async () => {
        const progress: Progress[] = [];

        await expect(
            filterAsync([1, 2, 3, 4], async (value) => value % 2 === 0, {
                batchSize: 2,
                statusUpdates: async (update) => {
                    progress.push(update);
                },
            })
        ).resolves.toEqual([2, 4]);
        expect(progress.map(({ current, total }) => ({ current, total }))).toEqual([
            { current: 2, total: 4 },
            { current: 4, total: 4 },
        ]);
    });
});

describe('ensureStoragePersisted', () => {
    const originalStorage = navigator.storage;

    afterEach(() => {
        vi.restoreAllMocks();
        Object.defineProperty(navigator, 'storage', {
            configurable: true,
            value: originalStorage,
        });
    });

    it('returns early when the storage API is unavailable', async () => {
        Object.defineProperty(navigator, 'storage', {
            configurable: true,
            value: undefined,
        });

        await expect(ensureStoragePersisted()).resolves.toBeUndefined();
    });

    it('returns early when storage is already persisted', async () => {
        Object.defineProperty(navigator, 'storage', {
            configurable: true,
            value: {
                persist: async () => true,
                persisted: async () => true,
            },
        });

        await expect(ensureStoragePersisted()).resolves.toBe(true);
    });

    it('warns when requesting persistence fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        Object.defineProperty(navigator, 'storage', {
            configurable: true,
            value: {
                persist: async () => false,
                persisted: async () => false,
            },
        });

        await expect(ensureStoragePersisted()).resolves.toBe(false);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining('[asbplayer][storage]'),
            'Storage could not be persisted, data may be cleared by the browser'
        );
    });
});

describe('iterateOverStringInBlocks', () => {
    it('iterates over a full gap when there are 0 blocks', () => {
        const calls: Array<[number, number, boolean]> = [];

        iterateOverStringInBlocks(
            'abcd',
            () => undefined,
            (left, right, block) => {
                calls.push([left, right, block !== undefined]);
            }
        );

        expect(calls).toEqual([[0, 4, false]]);
    });

    it('iterates over 1 block and surrounding gaps', () => {
        const calls: Array<[number, number, string | undefined]> = [];

        iterateOverStringInBlocks(
            'abcdef',
            (_, index) => (index === 0 ? { pos: [2, 4], label: 'block' } : undefined),
            (left, right, block) => {
                calls.push([left, right, block?.label]);
            }
        );

        expect(calls).toEqual([
            [0, 2, undefined],
            [2, 4, 'block'],
            [4, 6, undefined],
        ]);
    });

    it('iterates over 2 adjacent blocks without inventing extra gaps', () => {
        const calls: Array<[number, number, string | undefined]> = [];

        iterateOverStringInBlocks(
            'abcdef',
            (_, index) => {
                if (index === 0) return { pos: [0, 2], label: 'a' };
                if (index === 1) return { pos: [2, 4], label: 'b' };
                return undefined;
            },
            (left, right, block) => {
                calls.push([left, right, block?.label]);
            }
        );

        expect(calls).toEqual([
            [0, 2, 'a'],
            [2, 4, 'b'],
            [4, 6, undefined],
        ]);
    });
});

describe('getContiguousReading', () => {
    it('returns the original token text when there are no readings', () => {
        expect(getContiguousReading('飛び切り', { readings: [] })).toBe('飛び切り');
    });

    it('combines one reading with the unannotated text around it', () => {
        expect(
            getContiguousReading('お飛び切りだ', {
                readings: [{ pos: [1, 5], reading: 'とびきり' }],
            })
        ).toBe('おとびきりだ');
    });

    it('combines adjacent readings without adding separators', () => {
        expect(
            getContiguousReading('語学', {
                readings: [
                    { pos: [0, 1], reading: 'ご' },
                    { pos: [1, 2], reading: 'がく' },
                ],
            })
        ).toBe('ごがく');
    });
});

describe('areSubtitleModelsEqual', () => {
    const subtitle = {
        text: 'subtitle',
        displayTime: '00:01.000',
        displayEndTime: '00:02.000',
        originalText: 'original subtitle',
        textImage: {
            dataUrl: 'data:image/png;base64,image',
            screen: { width: 100, height: 50 },
            image: { width: 200, height: 100 },
        },
        start: 1000,
        end: 2000,
        originalStart: 1000,
        originalEnd: 2000,
        track: 0,
        index: 1,
        tokenization: {
            tokens: [
                {
                    pos: [0, 4],
                    states: [],
                    readings: [],
                    frequency: 1,
                },
            ],
        },
    } as any;

    it('compares independently allocated nested values', () => {
        expect(
            areSubtitleModelsEqual(subtitle, {
                ...subtitle,
                textImage: {
                    dataUrl: subtitle.textImage.dataUrl,
                    screen: { ...subtitle.textImage.screen },
                    image: { ...subtitle.textImage.image },
                },
                tokenization: {
                    tokens: [
                        {
                            ...subtitle.tokenization.tokens[0],
                            pos: [...subtitle.tokenization.tokens[0].pos],
                            states: [...subtitle.tokenization.tokens[0].states],
                            readings: [...subtitle.tokenization.tokens[0].readings],
                        },
                    ],
                },
            })
        ).toBe(true);
    });

    it.each([
        ['text', { text: 'different' }],
        ['display time', { displayTime: '00:02.000' }],
        ['display end time', { displayEndTime: '00:03.000' }],
        ['original text', { originalText: 'different original subtitle' }],
        [
            'text image',
            {
                textImage: {
                    ...subtitle.textImage,
                    image: { ...subtitle.textImage.image, width: 201 },
                },
            },
        ],
        ['start', { start: 1001 }],
        ['end', { end: 2001 }],
        ['original start', { originalStart: 1001 }],
        ['original end', { originalEnd: 2001 }],
        ['track', { track: 1 }],
        ['index', { index: 2 }],
        [
            'tokenization',
            {
                tokenization: {
                    tokens: [{ ...subtitle.tokenization.tokens[0], frequency: 2 }],
                },
            },
        ],
    ])('detects a change to the %s field', (_field, change) => {
        expect(areSubtitleModelsEqual(subtitle, { ...subtitle, ...change })).toBe(false);
    });
});

describe('areTokenizationsEqual', () => {
    const tokenization = {
        error: false,
        tokens: [
            {
                pos: [0, 1],
                status: 'known',
                states: ['ignored'],
                readings: [{ pos: [0, 1], reading: 'a' }],
                frequency: 1,
                gloss: 'first',
                groupingKey: 'group-a',
            },
        ],
    } as any;

    it('handles undefined values', () => {
        expect(areTokenizationsEqual(undefined, undefined)).toBe(true);
        expect(areTokenizationsEqual(tokenization, undefined)).toBe(false);
    });

    it('compares serialized external status metadata by value', () => {
        const annotated = {
            ...tokenization,
            tokens: [
                {
                    ...tokenization.tokens[0],
                    externalCandidateStatuses: [
                        { cardId: 1, status: 'known', suspended: false },
                        {
                            status: 'known',
                            suspended: false,
                            waniKani: {
                                subjectId: 2,
                                subjectLevel: 3,
                                assignmentId: 4,
                                availableAt: null,
                            },
                        },
                    ],
                },
            ],
        };
        const copy = JSON.parse(JSON.stringify(annotated));
        expect(areTokenizationsEqual(annotated, copy)).toBe(true);
        copy.tokens[0].externalCandidateStatuses[1].waniKani.assignmentId = 5;
        expect(areTokenizationsEqual(annotated, copy)).toBe(false);
    });

    it('returns true for structurally equal tokenizations', () => {
        expect(
            areTokenizationsEqual(tokenization, {
                ...tokenization,
                tokens: tokenization.tokens.map((token: any) => ({
                    ...token,
                    pos: [...token.pos],
                    states: [...token.states],
                    readings: token.readings.map((reading: any) => ({ ...reading, pos: [...reading.pos] })),
                    gloss: token.gloss,
                })),
            })
        ).toBe(true);
    });

    it('detects differences in tokenization error state', () => {
        expect(areTokenizationsEqual(tokenization, { ...tokenization, error: true })).toBe(false);
    });

    it('detects differences in token grouping keys', () => {
        expect(
            areTokenizationsEqual(tokenization, {
                ...tokenization,
                tokens: [{ ...tokenization.tokens[0], groupingKey: 'group-b' }],
            })
        ).toBe(false);
    });

    it('detects differences in token readings', () => {
        expect(
            areTokenizationsEqual(tokenization, {
                ...tokenization,
                tokens: [{ ...tokenization.tokens[0], readings: [{ pos: [0, 1], reading: 'b' }] }],
            })
        ).toBe(false);
    });
});

describe('AsyncSemaphore', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('validates constructor options', () => {
        expect(() => new AsyncSemaphore({ permits: 0 })).toThrow('Permits count must be positive');
        expect(() => new AsyncSemaphore({ permits: 1, lifetimeMs: -1 })).toThrow('Lifetime must be positive');
    });

    it('acquires immediately when permits are available', async () => {
        const semaphore = new AsyncSemaphore({ permits: 1 });
        await expect(semaphore.acquire()).resolves.toBe(1);
    });

    it('preserves FIFO order within the same priority', async () => {
        const semaphore = new AsyncSemaphore({ permits: 1 });
        const first = await semaphore.acquire();
        const secondPromise = semaphore.acquire();
        const thirdPromise = semaphore.acquire();

        semaphore.release(first);
        const second = await secondPromise;
        semaphore.release(second);
        const third = await thirdPromise;

        expect([second, third]).toEqual([2, 3]);
    });

    it('favors higher priorities when releasing permits', async () => {
        const semaphore = new AsyncSemaphore({ permits: 1 });
        const first = await semaphore.acquire();
        const lowPriorityPromise = semaphore.acquire(0);
        const highPriorityPromise = semaphore.acquire(2);

        semaphore.release(first);
        const highPriority = await highPriorityPromise;
        semaphore.release(highPriority);
        const lowPriority = await lowPriorityPromise;

        expect(highPriority).toBe(2);
        expect(lowPriority).toBe(3);
    });

    it('ignores duplicate releases without granting an extra permit', async () => {
        const semaphore = new AsyncSemaphore({ permits: 1 });
        const first = await semaphore.acquire();
        const queued = semaphore.acquire();

        semaphore.release(first);
        semaphore.release(first);
        const second = await queued;
        const next = semaphore.acquire();

        let nextAcquired = false;
        void next.then(() => {
            nextAcquired = true;
        });
        await Promise.resolve();

        expect(nextAcquired).toBe(false);
        semaphore.release(second);
        await expect(next).resolves.toBe(3);
        expect(second).toBe(2);
    });

    it('auto-releases an acquired permit after its lifetime expires', async () => {
        const semaphore = new AsyncSemaphore({ permits: 1, lifetimeMs: 1000 });
        await semaphore.acquire();
        const queued = semaphore.acquire();

        let queuedAcquired = false;
        void queued.then(() => {
            queuedAcquired = true;
        });
        await vi.advanceTimersByTimeAsync(999);
        expect(queuedAcquired).toBe(false);

        await vi.advanceTimersByTimeAsync(1);
        await expect(queued).resolves.toBe(2);
    });
});

// Regression test for https://github.com/asbplayer/asbplayer/issues/1064:
// cues sharing a start time (e.g. Netflix splitting one line into multiple cues)
// can be returned out of source order by SubtitleCollection, so display code
// must fall back to source index to keep cues in the order they were authored.
it('sorts subtitles by track, falling back to source index for ties', () => {
    const cues = [
        { track: 0, index: 1 },
        { track: 0, index: 0 },
    ];

    expect([...cues].sort(compareSubtitlesForDisplay)).toEqual([
        { track: 0, index: 0 },
        { track: 0, index: 1 },
    ]);
});

it('sorts subtitles by track first, regardless of source index', () => {
    const cues = [
        { track: 1, index: 0 },
        { track: 0, index: 1 },
    ];

    expect([...cues].sort(compareSubtitlesForDisplay)).toEqual([
        { track: 0, index: 1 },
        { track: 1, index: 0 },
    ]);
});

it('orders enabled subtitle tracks without mutating the source cues', () => {
    const cues = [
        { track: 2, index: 0 },
        { track: 1, index: 1 },
        { track: 0, index: 2 },
    ];

    expect(enabledSubtitlesInDisplayOrder(cues, { 1: true, 2: false })).toEqual([
        { track: 0, index: 2 },
        { track: 2, index: 0 },
    ]);
    expect(cues.map(({ index }) => index)).toEqual([0, 1, 2]);
});

it('maps showing and invisible subtitles in display order with their visibility', () => {
    const showing = [
        { track: 0, index: 1 },
        { track: 2, index: 0 },
    ];
    const invisible = [
        { track: 1, index: 3 },
        { track: 2, index: 2 },
    ];

    expect(mapSubtitlesForDisplay(showing, invisible, (subtitle, visible) => ({ ...subtitle, visible }))).toEqual([
        { track: 0, index: 1, visible: true },
        { track: 1, index: 3, visible: false },
        { track: 2, index: 0, visible: true },
        { track: 2, index: 2, visible: false },
    ]);
});

interface Example {
    id: number;
    label?: string;
    values: number[];
}

const comparators: FieldComparators<Example> = {
    id: (a, b) => a === b,
    label: (a, b) => a === b,
    values: (a, b) => arrayEquals(a, b),
};
const example: Example = { id: 1, label: 'first', values: [1, 2] };

describe('fieldsEqual', () => {
    it('compares separately allocated values regardless of key order', () => {
        expect(fieldsEqual(example, { values: [1, 2], label: 'first', id: 1 }, comparators)).toBe(true);
    });

    it.each([{ id: 2 }, { label: 'second' }, { label: undefined }, { values: [1, 3] }, { values: [1] }])(
        'detects a changed field: %j',
        (change) => {
            expect(fieldsEqual(example, { ...example, ...change }, comparators)).toBe(false);
        }
    );

    it('handles missing objects and identical references', () => {
        expect(fieldsEqual(undefined, undefined, comparators)).toBe(true);
        expect(fieldsEqual(example, undefined, comparators)).toBe(false);
        expect(fieldsEqual(undefined, example, comparators)).toBe(false);
        expect(fieldsEqual(example, example, comparators)).toBe(true);
    });

    it('compares empty objects', () => {
        expect(fieldsEqual({}, {}, {})).toBe(true);
    });

    it.each([
        { content: 'first', color: 'red', expected: true },
        { content: 'first', color: 'blue', expected: true },
        { content: 'second', color: 'red', expected: false },
        { content: 'second', color: 'blue', expected: false },
    ])('accepts allowed differences per field: %j', ({ content, color, expected }) => {
        const original = { content: 'first', color: 'red' };
        const equality: FieldComparators<typeof original> = {
            content: (a, b) => a === b,
            color: (a, b) => a === b,
        };
        const allowedDifferences: FieldComparators<typeof original> = {
            content: () => false,
            color: () => true,
        };
        expect(fieldsEqual(original, { content, color }, equality, allowedDifferences)).toBe(expected);
    });
});

describe('compareField', () => {
    it('uses the selected field comparator', () => {
        const changed: Example = { id: 2, values: [1, 2] };
        expect(compareField('id', example, changed, comparators)).toBe(false);
        expect(compareField('values', example, changed, comparators)).toBe(true);
        expect(compareField('label', example, changed, comparators)).toBe(false);
    });
});
