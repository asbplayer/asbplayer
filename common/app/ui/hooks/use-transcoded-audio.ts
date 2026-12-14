import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AudioTranscodeHost, AudioConversion } from '@project/common/audio-transcode';
import type { FileWithId } from '@project/common/file-selector';
import { audioCodecDisplayName, audioTrackRequiringTranscode, probeAudioTracks } from '@project/common/media-probe';
import type { ProbedAudioTrack } from '@project/common/media-probe';
import { asbError, asbTrace, asbWarn } from '@project/common/util/log';

type TranscodedAudio = AudioConversion & {
    /** Mining must use the chosen audio, even if conversion is unavailable or fails. */
    readonly required: boolean;
    /** Display name of the source codec being converted, e.g. "E-AC-3". */
    readonly codecName?: string;
    readonly fail: (conversionId: number, error: unknown) => void;
};

/**
 * Transcodes an explicit audio choice to Opus, or automatically converts unsupported source audio.
 */
export const useTranscodedAudio = (
    videoFile: FileWithId | undefined,
    host: AudioTranscodeHost | undefined,
    audioTrackIndex?: number
): TranscodedAudio => {
    const request = useMemo(() => ({ videoFile, host, audioTrackIndex }), [videoFile, host, audioTrackIndex]);
    const [result, setResult] = useState<{
        request: typeof request;
        conversion: AudioConversion;
        track?: ProbedAudioTrack;
        required: boolean;
    }>();
    const active = useRef<{ conversionId: number; controller: AbortController }>(undefined);
    const nextConversionId = useRef(0);

    useEffect(() => {
        const { videoFile, host, audioTrackIndex } = request;
        if (!videoFile || !host) return;

        const controller = new AbortController();
        const { signal } = controller;
        const conversionId = ++nextConversionId.current;
        let track: ProbedAudioTrack | undefined;
        let required = audioTrackIndex !== undefined;
        const update = (conversion: AudioConversion) => setResult({ request, conversion, track, required });

        void (async () => {
            try {
                if (audioTrackIndex !== undefined) {
                    track = (await probeAudioTracks(videoFile.file, signal)).find(
                        (candidate) => candidate.trackIndex === audioTrackIndex
                    );
                }
                if (signal.aborted) return;
                if (!track) track = await audioTrackRequiringTranscode(videoFile.file);
                if (signal.aborted) return;
                required = track !== undefined;
                if (!track || !host.supportsAudioPlayback()) {
                    update({ state: 'idle' });
                    return;
                }

                active.current = { conversionId, controller };
                update({ state: 'transcoding', conversionId });
                asbTrace('audio/transcode', 'Starting audio conversion', {
                    fileId: videoFile.id,
                    trackIndex: track.trackIndex,
                    codec: track.codec,
                });
                const blob = await host.transcodeAudio({
                    file: videoFile.file,
                    fileId: videoFile.id,
                    trackIndex: track.trackIndex,
                    onAudio: (audio) => {
                        if (!signal.aborted) update({ state: 'transcoding', conversionId, blob: audio });
                    },
                    signal,
                });
                if (signal.aborted) return;
                update({ state: 'ready', conversionId, blob });
                asbTrace('audio/transcode', 'Converted audio is ready for playback', {
                    fileId: videoFile.id,
                    outputBytes: blob.size,
                });
            } catch (error) {
                if (signal.aborted) return;
                if (active.current?.controller === controller) active.current = undefined;
                if (required) {
                    asbError('audio/transcode', 'Failed to transcode audio', {
                        fileId: videoFile.id,
                        trackIndex: track?.trackIndex ?? audioTrackIndex,
                        errorCode: error instanceof Error && 'code' in error ? error.code : undefined,
                        error,
                    });
                    update({ state: 'failed', error });
                } else {
                    asbWarn('audio/transcode', 'Could not determine whether audio needs conversion', { error });
                    update({ state: 'idle' });
                }
            }
        })();

        return () => {
            controller.abort();
            if (active.current?.controller === controller) active.current = undefined;
        };
    }, [request]);

    const fail = useCallback(
        (conversionId: number, error: unknown) => {
            if (active.current?.conversionId !== conversionId) return;
            active.current.controller.abort();
            active.current = undefined;
            setResult((current) =>
                current?.request === request ? { ...current, conversion: { state: 'failed', error } } : current
            );
        },
        [request]
    );

    return useMemo(() => {
        if (result?.request !== request) {
            const required = audioTrackIndex !== undefined;
            return { state: required && videoFile && host ? 'pending' : 'idle', required, fail };
        }
        return {
            ...result.conversion,
            required: result.required,
            codecName: result.track ? audioCodecDisplayName(result.track.codec) : undefined,
            fail,
        };
    }, [request, result, audioTrackIndex, videoFile, host, fail]);
};
