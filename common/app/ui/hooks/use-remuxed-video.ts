import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { videoRequiresRemux } from '@project/common/media-probe';
import type { RemuxVideoTarget } from '@project/common/media-probe';
import type { FfmpegSourcePayload, RemuxedVideoPayload } from '@project/common/protocol/message';
import { asbError, asbTrace, asbWarn } from '@project/common/util/log';

type RemuxedVideoResult = (
    | RemuxedVideoPayload
    | { readonly state: 'probing'; readonly remuxId?: never; readonly source?: never; readonly trackIndex?: never }
) & {
    readonly fail: (remuxId: number, error: unknown) => void;
};

/** Probes whether a Matroska or `hev1` MP4 video needs copy-only fMP4 remuxing (e.g. on Safari/iOS). */
export const useRemuxedVideo = (source: FfmpegSourcePayload | undefined): RemuxedVideoResult => {
    const [result, setResult] = useState<{
        id: string;
        remuxId: number;
        target: RemuxVideoTarget | undefined;
        failed?: boolean;
    }>();
    const nextRemuxId = useRef(0);

    useEffect(() => {
        if (!source) return;
        const controller = new AbortController();
        const { signal } = controller;
        const remuxId = ++nextRemuxId.current;

        void (async () => {
            try {
                const target = await videoRequiresRemux(source.file, signal);
                if (signal.aborted) return;
                if (target) {
                    asbTrace('video/remux', 'Using on-demand fMP4 video remux', {
                        sourceId: source.id,
                        trackIndex: target.trackIndex,
                        codec: target.codec,
                        mimeType: target.mimeType,
                    });
                }
                setResult({ id: source.id, remuxId, target });
            } catch (error) {
                if (signal.aborted) return;
                asbWarn('video/remux', 'Failed to probe video remux requirement; falling back to native playback', {
                    error,
                });
                setResult({ id: source.id, remuxId, target: undefined });
            }
        })();

        return () => controller.abort();
    }, [source]);

    const fail = useCallback((remuxId: number, error: unknown) => {
        asbError('video/remux', 'fMP4 video remux failed', { remuxId, error });
        setResult((current) => (current?.remuxId === remuxId ? { ...current, failed: true } : current));
    }, []);

    return useMemo<RemuxedVideoResult>(() => {
        if (!source) return { state: 'idle', fail };
        if (result?.id !== source.id) return { state: 'probing', fail };
        if (!result.target) return { state: 'idle', fail };
        if (result.failed) return { state: 'failed', fail };
        return {
            state: 'on-demand',
            remuxId: result.remuxId,
            source,
            trackIndex: result.target.trackIndex,
            mimeType: result.target.mimeType,
            fail,
        };
    }, [source, result, fail]);
};
