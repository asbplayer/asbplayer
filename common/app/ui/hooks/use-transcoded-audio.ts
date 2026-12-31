import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AudioConversion, AudioTranscodeHost } from '@project/common/audio-transcode';
import type { FileWithId } from '@project/common/file-selector';
import {
    audioCodecDisplayName,
    audioTrackRequiringTranscode,
    defaultAudioTrack,
    probeAudioTracks,
} from '@project/common/media-probe';
import type { ProbedAudioTrack } from '@project/common/media-probe';
import { asbError, asbTrace, asbWarn } from '@project/common/log';

type TranscodedAudio = AudioConversion & {
    /** Mining must use the chosen audio, even if conversion is unavailable or fails. */
    readonly required: boolean;
    /** Display name of the source codec being converted, e.g. "E-AC-3". */
    readonly codecName?: string;
    readonly fail: (conversionId: number, error: unknown) => void;
};

interface TranscodedAudioRequest {
    readonly videoFile: FileWithId | undefined;
    readonly host: AudioTranscodeHost | undefined;
    readonly audioTrackIndex: number | undefined;
    readonly requireExternalAudio: boolean;
}

/** Selects an explicit audio choice or unsupported source audio for on-demand windowed playback streaming. */
export const useTranscodedAudio = ({
    videoFile,
    host,
    audioTrackIndex,
    requireExternalAudio,
}: TranscodedAudioRequest): TranscodedAudio => {
    const [result, setResult] = useState<{
        request: TranscodedAudioRequest;
        conversion: AudioConversion;
        track?: ProbedAudioTrack;
        required: boolean;
    }>();
    // Confirming the track that auto-selection already resolved (undefined -> default trackIndex) keeps the live stream
    // and preserves its terminal state if playback later fails.
    const effectiveAudioTrackIndex =
        audioTrackIndex !== undefined &&
        result &&
        result.request.videoFile === videoFile &&
        result.request.host === host &&
        result.request.requireExternalAudio === requireExternalAudio &&
        result.request.audioTrackIndex === undefined &&
        result.track?.trackIndex === audioTrackIndex
            ? undefined
            : audioTrackIndex;
    const request = useMemo<TranscodedAudioRequest>(
        () => ({ videoFile, host, audioTrackIndex: effectiveAudioTrackIndex, requireExternalAudio }),
        [videoFile, host, effectiveAudioTrackIndex, requireExternalAudio]
    );
    const nextConversionId = useRef(0);

    useEffect(() => {
        const { videoFile, host, audioTrackIndex, requireExternalAudio } = request;
        if (!videoFile || !host) return;

        const controller = new AbortController();
        const { signal } = controller;
        const conversionId = ++nextConversionId.current;
        let track: ProbedAudioTrack | undefined;
        let required = audioTrackIndex !== undefined || requireExternalAudio;
        const update = (conversion: AudioConversion) => setResult({ request, conversion, track, required });

        void (async () => {
            try {
                if (audioTrackIndex !== undefined) {
                    track = (await probeAudioTracks(videoFile.file, signal)).find(
                        (candidate) => candidate.trackIndex === audioTrackIndex
                    );
                } else if (requireExternalAudio) {
                    track = defaultAudioTrack(await probeAudioTracks(videoFile.file, signal));
                }
                if (signal.aborted) return;
                if (!track && !requireExternalAudio) track = await audioTrackRequiringTranscode(videoFile.file, signal);
                if (signal.aborted) return;
                required = track !== undefined;
                if (!track) {
                    update({ state: 'idle' });
                    return;
                }
                if (!host.supportsAudioPlayback()) {
                    update(requireExternalAudio ? { state: 'failed' } : { state: 'idle' });
                    return;
                }

                asbTrace('audio/transcode', 'Using on-demand audio stream', {
                    fileId: videoFile.id,
                    trackIndex: track.trackIndex,
                    codec: track.codec,
                });
                update({
                    state: 'on-demand',
                    conversionId,
                    file: videoFile.file,
                    trackIndex: track.trackIndex,
                });
            } catch (error) {
                if (signal.aborted) return;
                asbError('audio/transcode', 'Failed to prepare on-demand audio stream', {
                    fileId: videoFile.id,
                    trackIndex: track?.trackIndex,
                    codec: track?.codec,
                    error,
                });
                update(required ? { state: 'failed' } : { state: 'idle' });
            }
        })();

        return () => controller.abort();
    }, [request]);

    const fail = useCallback(
        (conversionId: number, error: unknown) => {
            asbWarn('audio/transcode', 'On-demand audio stream failed during playback', { conversionId, error });
            setResult((current) =>
                current?.request === request && current.conversion.conversionId === conversionId
                    ? { ...current, conversion: { state: 'failed' } }
                    : current
            );
        },
        [request]
    );

    return useMemo<TranscodedAudio>(() => {
        if (!videoFile || !host) return { state: 'idle', required: false, fail };
        if (result?.request !== request) {
            return audioTrackIndex !== undefined || requireExternalAudio
                ? { state: 'pending', required: true, fail }
                : { state: 'idle', required: false, fail };
        }
        return {
            ...result.conversion,
            required: result.required,
            codecName: result.track ? audioCodecDisplayName(result.track.codec) : undefined,
            fail,
        };
    }, [videoFile, host, result, request, audioTrackIndex, requireExternalAudio, fail]);
};
