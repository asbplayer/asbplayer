import { useEffect, useMemo, useState } from 'react';
import type { FfmpegAudioClip, FfmpegSourcePayload } from '@project/common/protocol/message';
import { defaultPlayableAudioTrack, isFfmpegAudioCodecSupported, probeAudioTracks } from '@project/common/media-probe';
import type { ProbedAudioTrack } from '@project/common/media-probe';
import { asbWarn } from '@project/common/util/log';

export type FfmpegAudioClipTarget =
    | { readonly mode: 'disabled' }
    | { readonly mode: 'track'; readonly trackIndex: number }
    | { readonly mode: 'native'; readonly trackIndex: number | undefined };

/** Transcoded playback already resolved the track. Native playback needs only a container probe until capture. */
export const useFfmpegAudioClip = (
    source: FfmpegSourcePayload | undefined,
    target: FfmpegAudioClipTarget
): FfmpegAudioClip | undefined => {
    const [probe, setProbe] = useState<{ id: string; tracks: readonly ProbedAudioTrack[] }>();
    const nativeSource = target.mode === 'native' ? source : undefined;

    useEffect(() => {
        if (!nativeSource) return;
        const controller = new AbortController();
        const { signal } = controller;
        void probeAudioTracks(nativeSource.file, signal)
            .then((tracks) => {
                if (!signal.aborted) setProbe({ id: nativeSource.id, tracks });
            })
            .catch((error) => {
                if (!signal.aborted) asbWarn('audio/clip', 'Failed to probe audio tracks for clipping', { error });
            });
        return () => controller.abort();
    }, [nativeSource]);

    return useMemo(() => {
        if (!source || target.mode === 'disabled') return;
        if (target.mode === 'track') return { source, trackIndex: target.trackIndex };
        if (probe?.id !== source.id) return;

        const { tracks } = probe;
        const selected =
            (target.trackIndex !== undefined ? tracks[target.trackIndex] : undefined) ??
            defaultPlayableAudioTrack(tracks);
        if (selected && isFfmpegAudioCodecSupported(selected.codec)) return { source, trackIndex: selected.trackIndex };
    }, [source, target, probe]);
};
