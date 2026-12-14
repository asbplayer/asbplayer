import { readFileSync } from 'fs';
import { join } from 'path';
import { createInstance } from 'i18next';
import type { TFunction } from 'i18next';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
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

let t: TFunction;
let app: HTMLDivElement;
let scope: HTMLDivElement;

beforeAll(async () => {
    const i18n = createInstance();
    const translations = JSON.parse(readFileSync(join(__dirname, '../locales/en.json'), 'utf8'));
    await i18n.init({ lng: 'en', resources: { en: { translation: translations } } });
    t = i18n.t;
});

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
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    await vi.runAllTimersAsync();
    vi.useRealTimers();
});

const draw = (first: TokenStatus, second: TokenStatus, ignored = false) => {
    const tracks = makeDictionaryTracks(makeDictionaryTrack({ dictionaryCollectWords: true }));
    const subtitle = makeSubtitle({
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

const label = () => document.body.querySelector<HTMLElement>(':scope > span[aria-hidden="true"]');

const underlineColors = () =>
    Array.from(label()?.children ?? [], (part) => (part as HTMLElement).style.borderBottomColor);

const recordFade = () => {
    const { promise: finished, resolve } = Promise.withResolvers<void>();
    const animate = vi.fn().mockReturnValue({ finished });
    HTMLElement.prototype.animate = animate; // jsdom doesn't implement animations
    return { animate, resolve };
};

it('labels the previous and new status once the new status renders', async () => {
    const fade = recordFade();
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    app.setAttribute('aria-hidden', 'true'); // The status menu hides the app until it closes.
    showTokenCollectionFeedback(target, TokenStatus.LEARNING, t);
    expect(label()).toBeNull();
    app.removeAttribute('aria-hidden');

    draw(TokenStatus.LEARNING, TokenStatus.UNKNOWN);
    await Promise.resolve();
    expect(label()).toBeNull();

    draw(TokenStatus.LEARNING, TokenStatus.LEARNING);
    await Promise.resolve();
    expect(label()?.textContent).toBe('Unknown → Learning');
    expect(underlineColors()).toEqual(['rgb(255, 165, 0)', 'rgb(255, 255, 0)']);
    expect(label()?.style.left).toBe('120px'); // Centered over the word
    expect(label()?.style.top).toBe('96px');
    expect(fade.animate).toHaveBeenCalledOnce();

    fade.resolve();
    await Promise.resolve();
    expect(label()).toBeNull();
});

it('labels an ignore toggle in both directions', async () => {
    const target = draw(TokenStatus.LEARNING, TokenStatus.LEARNING);
    showTokenCollectionFeedback(target, null, t);
    await vi.advanceTimersByTimeAsync(800);
    expect(label()).toBeNull();

    const ignored = draw(TokenStatus.LEARNING, TokenStatus.MATURE, true);
    await Promise.resolve();
    expect(label()?.textContent).toBe('Learning → Ignored');
    expect(underlineColors()).toEqual(['rgb(255, 255, 0)', '']);
    await vi.advanceTimersByTimeAsync(1500);
    expect(label()).toBeNull();

    showTokenCollectionFeedback(ignored, null, t);
    draw(TokenStatus.LEARNING, TokenStatus.MATURE);
    await Promise.resolve();
    expect(label()?.textContent).toBe('Ignored → Mature');
});

it('labels a status revealed from another source after uncollecting a word', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.LEARNING);
    showTokenCollectionFeedback(target, TokenStatus.UNCOLLECTED, t);
    draw(TokenStatus.UNKNOWN, TokenStatus.YOUNG);
    await Promise.resolve();
    expect(label()?.textContent).toBe('Learning → Young');
});

it.each([
    { description: 'already has the requested status', ignored: false, text: 'Unknown' },
    { description: 'stays ignored', ignored: true, text: 'Ignored' },
])('labels the current state at once when the word $description', ({ ignored, text }) => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN, ignored);
    showTokenCollectionFeedback(target, TokenStatus.UNKNOWN, t);
    expect(label()?.textContent).toBe(text);
});

it('shows nothing if the new status does not render in time', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    showTokenCollectionFeedback(target, TokenStatus.LEARNING, t);
    await vi.advanceTimersByTimeAsync(5000);

    draw(TokenStatus.LEARNING, TokenStatus.LEARNING);
    await Promise.resolve();
    expect(label()).toBeNull();
});

it('replaces pending feedback for the same word and stops when the cue disappears', async () => {
    const target = draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN);
    showTokenCollectionFeedback(target, TokenStatus.LEARNING, t);
    showTokenCollectionFeedback(target, TokenStatus.YOUNG, t);
    draw(TokenStatus.UNKNOWN, TokenStatus.LEARNING);
    await Promise.resolve();
    expect(label()).toBeNull();

    draw(TokenStatus.UNKNOWN, TokenStatus.YOUNG);
    await Promise.resolve();
    expect(label()?.textContent).toBe('Unknown → Young');
    await vi.advanceTimersByTimeAsync(1500);

    showTokenCollectionFeedback(draw(TokenStatus.UNKNOWN, TokenStatus.UNKNOWN), TokenStatus.LEARNING, t);
    scope.replaceChildren();
    await Promise.resolve();
    draw(TokenStatus.UNKNOWN, TokenStatus.LEARNING);
    await Promise.resolve();
    expect(label()).toBeNull();
});
