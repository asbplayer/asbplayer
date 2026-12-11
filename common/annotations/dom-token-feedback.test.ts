import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    makeDictionaryTrack,
    makeDictionaryTracks,
    makeSubtitle,
    makeToken,
} from '@project/common/annotations/annotations-test-utils';
import {
    ASB_SUBTITLE_KEY_ATTRIBUTE,
    ASB_TOKEN_CLASS,
    ASB_TOKEN_CONTAINER_CLASS,
    subtitleDomKey,
} from '@project/common/annotations/dom-annotations';
import { parseTokenFromElement } from '@project/common/annotations/dom-hovered-token';
import { showTokenCollectionFeedback } from '@project/common/annotations/dom-token-feedback';
import { renderRichTextOntoSubtitles } from '@project/common/annotations/render-annotations';
import { TokenState, TokenStatus } from '@project/common/settings';

let app: HTMLDivElement;
let scope: HTMLDivElement;

beforeEach(() => {
    vi.useFakeTimers();
    app = document.createElement('div');
    scope = document.createElement('div');
    scope.className = ASB_TOKEN_CONTAINER_CLASS;
    app.append(scope);
    document.body.append(app);
});

afterEach(async () => {
    app.remove();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const draw = (first: TokenStatus, second: TokenStatus, ignored = false, index = 0) => {
    const tracks = makeDictionaryTracks(makeDictionaryTrack({ dictionaryCollectWords: true }));
    const subtitle = makeSubtitle({
        index,
        source: { cueId: 1, loadId: 'load' },
        text: 'word word',
        tokenization: {
            tokens: [
                makeToken({ pos: [0, 4], status: first }),
                makeToken({ pos: [5, 9], status: second, states: ignored ? [TokenState.IGNORED] : [] }),
            ],
        },
    });
    const html = renderRichTextOntoSubtitles([subtitle], 'video', tracks, {
        adaptiveWordVisibilityEnabled: false,
    }).get(subtitle.index)?.richText;
    scope.innerHTML = `<span data-track="0" ${ASB_SUBTITLE_KEY_ATTRIBUTE}="${subtitleDomKey(subtitle)}">${html}</span>`;
    const words = scope.querySelectorAll<HTMLElement>(`.${ASB_TOKEN_CLASS}`);
    words.forEach((word, i) => {
        const rect = new DOMRect(100 * i, 100, 40, 20);
        word.getBoundingClientRect = () => rect;
        word.getClientRects = () => Object.assign([rect], { item: (index: number) => (index === 0 ? rect : null) });
    });
    return parseTokenFromElement(words[1])!;
};

const marker = () => document.body.querySelector<HTMLElement>(':scope > span[aria-hidden="true"]');

const recordFade = (element: HTMLElement) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { promise: finished, resolve } = Promise.withResolvers<void>();
    const animate = vi.fn().mockReturnValue({ finished, cancel: resolve });
    element.animate = animate;
    return { animate, resolve };
};

it('holds the current color for half a second before the updated color rises', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    app.setAttribute('aria-hidden', 'true'); // The status menu hides the app until it closes.
    showTokenCollectionFeedback(target, TokenStatus.LEARNING);
    const initialMarker = marker()!;
    expect(initialMarker.style.left).toBe('110px');
    expect(initialMarker.style.backgroundColor).toBe('rgb(255, 165, 0)');
    app.removeAttribute('aria-hidden');
    const fade = recordFade(initialMarker);

    draw(TokenStatus.LEARNING, TokenStatus.UNKNOWN);
    await Promise.resolve();
    expect(marker()?.style.backgroundColor).toBe('rgb(255, 165, 0)');

    draw(TokenStatus.LEARNING, TokenStatus.LEARNING, false, 1);
    await vi.advanceTimersByTimeAsync(499);
    expect(marker()).toBe(initialMarker);
    expect(initialMarker.style.backgroundColor).toBe('rgb(255, 165, 0)');
    expect(fade.animate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(initialMarker.style.left).toBe('110px');
    expect(initialMarker.style.backgroundColor).toBe('rgb(255, 255, 0)');
    expect(fade.animate).toHaveBeenCalledWith(
        expect.arrayContaining([{ opacity: 0, transform: 'translateY(-16px)' }]),
        expect.anything()
    );
    fade.resolve();
    await Promise.resolve();
    expect(marker()).toBeNull();
});

it('keeps the current marker visible while a slower ignore toggle is pending', async () => {
    const target = draw(TokenStatus.LEARNING, TokenStatus.LEARNING);
    showTokenCollectionFeedback(target, null);
    await vi.advanceTimersByTimeAsync(800);
    expect(marker()?.style.backgroundColor).toBe('rgb(255, 255, 0)');

    const ignored = draw(TokenStatus.LEARNING, TokenStatus.MATURE, true);
    await Promise.resolve();
    const icon = marker()?.querySelector('svg');
    expect(icon?.getAttribute('width')).toBe('24');
    expect(icon?.getAttribute('height')).toBe('24');
    expect(marker()?.style.backgroundColor).toBe('');
    await vi.advanceTimersByTimeAsync(650);

    showTokenCollectionFeedback(ignored, null);
    expect(marker()?.querySelector('svg')).toBeInstanceOf(SVGElement);
    draw(TokenStatus.LEARNING, TokenStatus.LEARNING);
    await vi.advanceTimersByTimeAsync(500);
    expect(marker()?.querySelector('svg')).toBeNull();
    expect(marker()?.style.backgroundColor).toBe('rgb(255, 255, 0)');
});

it('fades after half a second when the requested status already matches', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    showTokenCollectionFeedback(target, TokenStatus.UNKNOWN);
    const initialMarker = marker()!;
    const fade = recordFade(initialMarker);

    await vi.advanceTimersByTimeAsync(499);
    expect(fade.animate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(initialMarker.style.backgroundColor).toBe('rgb(255, 165, 0)');
    expect(fade.animate).toHaveBeenCalledWith(
        expect.arrayContaining([{ opacity: 0, transform: 'none' }]),
        expect.anything()
    );
    fade.resolve();
    await Promise.resolve();
    expect(marker()).toBeNull();
});

it('fades the ignored icon after half a second when marking a status keeps the word ignored', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN, true);
    showTokenCollectionFeedback(target, TokenStatus.LEARNING);
    const initialMarker = marker()!;
    expect(initialMarker.querySelector('svg')).toBeInstanceOf(SVGElement);
    const fade = recordFade(initialMarker);

    draw(TokenStatus.UNKNOWN, TokenStatus.LEARNING, true);
    await vi.advanceTimersByTimeAsync(499);
    expect(fade.animate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(initialMarker.querySelector('svg')).toBeInstanceOf(SVGElement);
    expect(fade.animate).toHaveBeenCalledWith(
        expect.arrayContaining([{ opacity: 0, transform: 'none' }]),
        expect.anything()
    );
    fade.resolve();
    await Promise.resolve();
    expect(marker()).toBeNull();
});

it('fades the current color in place when the update times out', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    showTokenCollectionFeedback(target, TokenStatus.LEARNING);
    const initialMarker = marker()!;
    const fade = recordFade(initialMarker);

    await vi.advanceTimersByTimeAsync(4999);
    expect(fade.animate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(initialMarker.style.backgroundColor).toBe('rgb(255, 165, 0)');
    expect(fade.animate).toHaveBeenCalledWith(
        expect.arrayContaining([{ opacity: 0, transform: 'none' }]),
        expect.anything()
    );

    draw(TokenStatus.LEARNING, TokenStatus.LEARNING);
    await Promise.resolve();
    expect(initialMarker.style.backgroundColor).toBe('rgb(255, 165, 0)');
    fade.resolve();
    await Promise.resolve();
    expect(marker()).toBeNull();
});

it('replaces a pending marker for the same word and removes it when the cue disappears', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    showTokenCollectionFeedback(target, TokenStatus.LEARNING);
    const firstMarker = marker()!;
    showTokenCollectionFeedback(target, TokenStatus.YOUNG);
    expect(firstMarker.isConnected).toBe(false);
    expect(marker()?.style.backgroundColor).toBe('rgb(255, 165, 0)');

    scope.replaceChildren();
    await Promise.resolve();
    expect(marker()).toBeNull();

    showTokenCollectionFeedback(draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN), TokenStatus.LEARNING);
    expect(marker()).toBeInstanceOf(HTMLElement);
    app.remove();
    await Promise.resolve();
    expect(marker()).toBeNull();
});
