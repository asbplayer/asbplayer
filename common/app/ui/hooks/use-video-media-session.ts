import { useCallback, useEffect, useRef } from 'react';
import type { PlaybackState } from '@project/common';

export interface MediaSessionPlaybackState extends Pick<PlaybackState, 'paused' | 'timestampMs'> {
    readonly playbackRate: number;
}

interface VideoMediaSessionOptions {
    video: HTMLVideoElement | undefined;
    title: string | undefined;
    fallbackArtworkUrl: string;
    durationMs: number;
    seekIntervalSeconds: number;
    onPlay: () => void;
    onPause: () => void;
    onSeek: (timestampMs: number) => void;
}

const artworkEvents = ['timeupdate', 'pause', 'ended'];
const artworkMaxDimension = 512;

function videoArtwork(video: HTMLVideoElement): MediaImage | undefined {
    const { videoWidth, videoHeight } = video;
    const scale = Math.min(1, artworkMaxDimension / Math.max(videoWidth, videoHeight));
    const canvas = video.ownerDocument.createElement('canvas');
    canvas.width = Math.max(1, Math.round(videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoHeight * scale));

    try {
        const context = canvas.getContext('2d');
        if (!context) return;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const src = canvas.toDataURL('image/jpeg', 0.8);
        if (src.startsWith('data:image/jpeg')) {
            return { src, sizes: `${canvas.width}x${canvas.height}`, type: 'image/jpeg' };
        }
    } catch {
        // A browser that cannot read the video frame keeps the app artwork.
    }
}

/** Publishes the media to the system's Now Playing controls. Returns the function that publishes playback state. */
export const useVideoMediaSession = ({
    video,
    title,
    fallbackArtworkUrl,
    durationMs,
    seekIntervalSeconds,
    onPlay,
    onPause,
    onSeek,
}: VideoMediaSessionOptions): ((playback: MediaSessionPlaybackState) => void) => {
    const playbackRef = useRef<MediaSessionPlaybackState>(undefined);
    const publishPlaybackRef = useRef<() => void>(undefined);

    useEffect(() => {
        const session = navigator.mediaSession;
        if (!session || !video || !title || typeof MediaMetadata !== 'function') return;

        const metadata = new MediaMetadata({ title, artwork: [{ src: fallbackArtworkUrl, type: 'image/png' }] });
        session.metadata = metadata;

        const captureArtwork = () => {
            if (video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
            if (!video.videoWidth || !video.videoHeight || video.currentTime <= 0) return;
            if (video.currentTime < 1 && !video.paused && !video.ended) return;

            // Capture once after playback has advanced. Sampling the existing frame avoids a seek or a second decoder.
            for (const event of artworkEvents) video.removeEventListener(event, captureArtwork);
            const artwork = videoArtwork(video);
            if (artwork) metadata.artwork = [artwork];
        };
        for (const event of artworkEvents) video.addEventListener(event, captureArtwork);
        captureArtwork();

        return () => {
            for (const event of artworkEvents) video.removeEventListener(event, captureArtwork);
            session.metadata = null;
        };
    }, [video, title, fallbackArtworkUrl]);

    useEffect(() => {
        const session = navigator.mediaSession;
        if (!session || !video || !title) return;

        const duration = durationMs / 1000;
        const publishPlayback = () => {
            const playback = playbackRef.current;
            session.playbackState = !playback || playback.paused ? 'paused' : 'playing';
            if (playback && Number.isFinite(duration) && duration > 0 && playback.playbackRate > 0) {
                session.setPositionState?.({
                    duration,
                    playbackRate: playback.playbackRate,
                    position: Math.min(duration, Math.max(0, playback.timestampMs / 1000)),
                });
            } else {
                session.setPositionState?.();
            }
        };

        const seek = (seconds: number) => {
            if (Number.isFinite(seconds)) onSeek(Math.max(0, seconds) * 1000);
        };
        const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
            ['play', onPlay],
            ['pause', onPause],
            ['seekbackward', ({ seekOffset }) => seek(video.currentTime - (seekOffset ?? seekIntervalSeconds))],
            ['seekforward', ({ seekOffset }) => seek(video.currentTime + (seekOffset ?? seekIntervalSeconds))],
            [
                'seekto',
                ({ seekTime }) => {
                    if (seekTime !== undefined) seek(seekTime);
                },
            ],
        ];
        const registeredActions: MediaSessionAction[] = [];
        for (const [action, handler] of handlers) {
            try {
                session.setActionHandler(action, handler);
                registeredActions.push(action);
            } catch {
                // Browser support varies per action.
            }
        }

        publishPlaybackRef.current = publishPlayback;
        publishPlayback();

        return () => {
            publishPlaybackRef.current = undefined;
            for (const action of registeredActions) session.setActionHandler(action, null);
            session.playbackState = 'none';
            session.setPositionState?.();
        };
    }, [video, title, durationMs, seekIntervalSeconds, onPlay, onPause, onSeek]);

    return useCallback((playback: MediaSessionPlaybackState) => {
        playbackRef.current = playback;
        publishPlaybackRef.current?.();
    }, []);
};
