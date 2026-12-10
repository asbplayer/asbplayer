import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { usePictureInPicture } from '@project/common/app/ui/hooks/use-picture-in-picture';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
});

function makeVideo({ hasVideoTrack = true, standard }: { hasVideoTrack?: boolean; standard?: boolean }) {
    const owner = document.implementation.createHTMLDocument();
    const video = owner.createElement('video');
    const changeWindow = (active: boolean) => {
        Object.defineProperty(owner, 'pictureInPictureElement', { configurable: true, value: active ? video : null });
        video.dispatchEvent(new Event(active ? 'enterpictureinpicture' : 'leavepictureinpicture'));
    };
    Object.defineProperties(video, {
        videoWidth: { configurable: true, value: hasVideoTrack ? 320 : 0 },
        videoHeight: { configurable: true, value: hasVideoTrack ? 180 : 0 },
    });
    if (standard !== undefined) {
        Object.defineProperties(owner, {
            pictureInPictureEnabled: { value: standard },
            exitPictureInPicture: { value: async () => changeWindow(false) },
        });
        Object.defineProperty(video, 'requestPictureInPicture', {
            configurable: true,
            value: async () => changeWindow(true),
        });
    }
    return { owner, video, changeWindow };
}

async function renderControl(video: HTMLVideoElement) {
    const Control = () => {
        const pictureInPicture = usePictureInPicture(video);
        return pictureInPicture ? (
            <button aria-pressed={pictureInPicture.active} onClick={pictureInPicture.toggle} />
        ) : null;
    };
    await act(async () => root.render(<Control />));
    return () => container.querySelector('button');
}

it('offers the control when video metadata arrives and reflects native window dismissal', async () => {
    const { owner, video, changeWindow } = makeVideo({ hasVideoTrack: false, standard: true });
    const button = await renderControl(video);
    expect(button()).toBeNull();

    await act(async () => {
        Object.defineProperties(video, { videoWidth: { value: 320 }, videoHeight: { value: 180 } });
        video.dispatchEvent(new Event('loadedmetadata'));
    });
    expect(button()?.getAttribute('aria-pressed')).toBe('false');

    await act(async () => button()?.click());
    expect(owner.pictureInPictureElement).toBe(video);
    expect(button()?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => changeWindow(false));
    expect(button()?.getAttribute('aria-pressed')).toBe('false');

    await act(async () => button()?.click());
    await act(async () => button()?.click());
    expect(owner.pictureInPictureElement).toBeNull();
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
});

it('hides the control when WebKit rejects PiP for a video despite exposing the standard API', async () => {
    const { video } = makeVideo({ standard: true });
    Object.defineProperty(video, 'webkitSupportsPresentationMode', { value: () => false });
    const button = await renderControl(video);
    expect(button()).toBeNull();
});

it('toggles PiP with the WebKit presentation API when it is the available API', async () => {
    const { video } = makeVideo({});
    Object.defineProperties(video, {
        webkitSupportsPresentationMode: { value: () => true },
        webkitPresentationMode: { value: 'inline', writable: true },
        webkitSetPresentationMode: {
            value(mode: string) {
                Object.defineProperty(video, 'webkitPresentationMode', { value: mode });
                video.dispatchEvent(new Event('webkitpresentationmodechanged'));
            },
        },
    });
    const button = await renderControl(video);
    await act(async () => button()?.click());
    expect(button()?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => button()?.click());
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
});

it('logs a rejected request and leaves the control unpressed', async () => {
    const { video } = makeVideo({ standard: true });
    const error = new DOMException('PiP requires a gesture', 'NotAllowedError');
    Object.defineProperty(video, 'requestPictureInPicture', { value: () => Promise.reject(error) });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const button = await renderControl(video);

    try {
        await act(async () => button()?.click());
        expect(consoleError).toHaveBeenCalledWith(expect.anything(), 'Picture-in-Picture request failed', error);
        expect(button()?.getAttribute('aria-pressed')).toBe('false');
    } finally {
        consoleError.mockRestore();
    }
});
