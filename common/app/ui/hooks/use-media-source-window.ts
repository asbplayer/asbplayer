import { useEffect, useRef, useState } from 'react';
import type { OnDemandMediaStream } from '@project/common/media-stream/ffmpeg-runtime';
import { createMediaSourceWindow } from '@project/common/media-stream/media-source-window';
import type { MediaSourceWindow } from '@project/common/media-stream/media-source-window';
import type { MediaBufferPlan, MediaBufferPlanQuery, MediaTimeRange } from '@project/common/playback/media/media';
import { asbTrace } from '@project/common/util/log';

export interface ActiveOnDemandStreamRequest {
    readonly id: number;
    readonly mimeType: string;
    readonly open: (signal: AbortSignal) => Promise<OnDemandMediaStream>;
}

/**
 * Manages a MediaSource / ManagedMediaSource sliding window in the document that owns `element`.
 * Re-opens whenever the active stream id, host key, or attached element changes and revokes the old URL on detach.
 */
export const useMediaSourceWindow = ({
    request,
    element,
    hostKey,
    logCategory,
    getBufferPlan,
    onBuffered,
    onError,
}: {
    request: ActiveOnDemandStreamRequest | undefined;
    element: HTMLMediaElement | null | undefined;
    hostKey: unknown;
    logCategory: string;
    getBufferPlan: (currentTimeMs: number, query: MediaBufferPlanQuery) => MediaBufferPlan | undefined;
    onBuffered: (range: MediaTimeRange | undefined) => void;
    onError: (streamId: number, error: unknown) => void;
}): string | undefined => {
    const [playback, setPlayback] = useState<{
        url: string;
        streamId: number;
        element: HTMLMediaElement;
        hostKey: unknown;
    }>();
    const latest = useRef({ request, logCategory, getBufferPlan, onBuffered, onError });
    latest.current = { request, logCategory, getBufferPlan, onBuffered, onError };
    const streamId = request?.id;

    useEffect(() => {
        const current = latest.current.request;
        if (!current || !element) {
            setPlayback(undefined);
            latest.current.onBuffered(undefined);
            return;
        }

        const controller = new AbortController();
        let stream: OnDemandMediaStream | undefined;
        let mediaWindow: MediaSourceWindow | undefined;
        setPlayback(undefined);
        latest.current.onBuffered(undefined);

        void (async () => {
            try {
                const opened = await current.open(controller.signal);
                if (controller.signal.aborted) {
                    opened.dispose();
                    return;
                }
                stream = opened;
                mediaWindow = createMediaSourceWindow({
                    element,
                    mimeType: current.mimeType,
                    durationMs: opened.durationMs,
                    initSegment: opened.initSegment,
                    logCategory: latest.current.logCategory,
                    readChunk: () => opened.readChunk(),
                    seek: (targetMs) => opened.seek(targetMs),
                    getBufferPlan: (currentTimeMs, query) => latest.current.getBufferPlan(currentTimeMs, query),
                    onBuffered: (range) => latest.current.onBuffered(range),
                    onError: (error) => latest.current.onError(current.id, error),
                });
                asbTrace(latest.current.logCategory, 'Opened on-demand windowed media stream', {
                    url: mediaWindow.url,
                    mimeType: current.mimeType,
                });
                setPlayback({ url: mediaWindow.url, streamId: current.id, element, hostKey });
            } catch (error) {
                if (!controller.signal.aborted) latest.current.onError(current.id, error);
            }
        })();

        return () => {
            controller.abort();
            mediaWindow?.dispose();
            stream?.dispose();
        };
    }, [streamId, element, hostKey]);

    return playback && playback.streamId === streamId && playback.element === element && playback.hostKey === hostKey
        ? playback.url
        : undefined;
};
