import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useVideoMediaSession } from '@project/common/app/ui/hooks/use-video-media-session';
import type { MediaSessionPlaybackState } from '@project/common/app/ui/hooks/use-video-media-session';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('publishes the title and position, upgrades app artwork to a frame, and routes system controls', async () => {
    const video = document.createElement('video');
    Object.defineProperty(video, 'paused', { value: true, configurable: true });
    video.currentTime = 20;
    const actions = new Map<MediaSessionAction, MediaSessionActionHandler>();
    const session = {
        metadata: null,
        playbackState: 'none',
        setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
            if (action === 'seekbackward') throw new DOMException('Unsupported', 'NotSupportedError');
            if (handler === null) actions.delete(action);
            else actions.set(action, handler);
        },
        setPositionState: vi.fn(),
    };
    vi.stubGlobal('navigator', { mediaSession: session });
    vi.stubGlobal(
        'MediaMetadata',
        class {
            readonly title;
            readonly artwork;
            constructor({ title, artwork }: MediaMetadataInit) {
                this.title = title;
                this.artwork = artwork;
            }
        }
    );
    const onPlay = vi.fn();
    const onPause = vi.fn();
    const onSeek = vi.fn();
    const container = document.createElement('div');
    const root = createRoot(container);
    const fallbackArtworkUrl = new URL('/background-colored.png', location.href).href;
    const thumbnailUrl = 'data:image/jpeg;base64,dGh1bWJuYWls';
    const drawImage = vi.fn();
    const getContext = vi
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const encodeThumbnail = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(thumbnailUrl);
    let publishPlayback: (playback: MediaSessionPlaybackState) => void = () => {};
    const Player = ({ title }: { title: string }) => {
        publishPlayback = useVideoMediaSession({
            video,
            title,
            fallbackArtworkUrl,
            durationMs: 90_000,
            seekIntervalSeconds: 3,
            onPlay,
            onPause,
            onSeek,
        });
        return null;
    };

    try {
        await act(async () => root.render(<Player title="Current media.mkv" />));
        expect(session.metadata).toMatchObject({
            title: 'Current media.mkv',
            artwork: [{ src: fallbackArtworkUrl, type: 'image/png' }],
        });
        expect(session.playbackState).toBe('paused');
        expect(session.setPositionState).toHaveBeenLastCalledWith();

        publishPlayback({ paused: true, timestampMs: 20_000, playbackRate: 1 });
        expect(session.playbackState).toBe('paused');
        expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 90, position: 20, playbackRate: 1 });

        actions.get('play')?.({ action: 'play' });
        actions.get('pause')?.({ action: 'pause' });
        actions.get('seekforward')?.({ action: 'seekforward' });
        actions.get('seekto')?.({ action: 'seekto', seekTime: 0 });
        expect(onPlay).toHaveBeenCalledOnce();
        expect(onPause).toHaveBeenCalledOnce();
        expect(onSeek.mock.calls).toEqual([[23_000], [0]]);

        publishPlayback({ paused: false, timestampMs: 23_000, playbackRate: 1.5 });
        expect(session.playbackState).toBe('playing');
        expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 90, position: 23, playbackRate: 1.5 });

        Object.defineProperty(video, 'paused', { value: false });
        video.currentTime = 23;
        Object.defineProperties(video, {
            readyState: { value: HTMLMediaElement.HAVE_CURRENT_DATA },
            videoWidth: { value: 1280 },
            videoHeight: { value: 720 },
        });
        video.dispatchEvent(new Event('timeupdate'));
        video.dispatchEvent(new Event('timeupdate'));
        expect(drawImage).toHaveBeenCalledExactlyOnceWith(video, 0, 0, 512, 288);
        expect(session.metadata).toMatchObject({
            title: 'Current media.mkv',
            artwork: [{ src: thumbnailUrl, sizes: '512x288', type: 'image/jpeg' }],
        });

        await act(async () => root.render(<Player title="Current media.mkv" />));
        expect(actions.get('play')).toBe(onPlay);
        expect(session.playbackState).toBe('playing');
    } finally {
        await act(async () => root.unmount());
        getContext.mockRestore();
        encodeThumbnail.mockRestore();
        vi.unstubAllGlobals();
    }
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
    expect(actions.size).toBe(0);
    expect(session.setPositionState).toHaveBeenLastCalledWith();
});
