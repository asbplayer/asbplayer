import { useEffect, useRef, useState } from 'react';
import type { FfmpegAudioClip } from '@project/common/protocol/message';
import { registerFfmpegAudioClipSource } from '@project/common/audio-transcode';
import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import type { FileWithId } from '@project/common/file-selector';
import { defaultPlayableAudioTrack, probeAudioTracks } from '@project/common/media-probe';
import { asbTrace, asbWarn } from '@project/common/util/log';

export type FfmpegAudioClipTarget =
    | { readonly mode: 'disabled' }
    /** Register an already-resolved track directly (e.g. active on-demand transcoded playback). */
    | { readonly mode: 'track'; readonly trackIndex: number }
    /** Probe the natively played track and register it lazily for FFmpeg clip extraction. */
    | { readonly mode: 'native'; readonly trackIndex: number | undefined };

/**
 * Sole owner of FFmpeg audio clip source registration for both transcoded and natively played local files.
 *
 * FFmpeg is never downloaded or started during native playback; it loads only if the user mines,
 * previews, or exports an audio clip. Registered track keys remain alive until the video file unloads
 * so switching audio tracks preserves copy-history clips from earlier tracks.
 */
export const useFfmpegAudioClip = ({
    videoFile,
    host,
    target,
}: {
    videoFile: FileWithId | undefined;
    host: AudioTranscodeHost | undefined;
    target: FfmpegAudioClipTarget;
}): FfmpegAudioClip | undefined => {
    const mode = target.mode;
    const targetTrackIndex = target.mode === 'disabled' ? undefined : target.trackIndex;
    const [clip, setClip] = useState<{
        videoFile: FileWithId;
        host: AudioTranscodeHost;
        mode: FfmpegAudioClipTarget['mode'];
        targetTrackIndex: number | undefined;
        value: FfmpegAudioClip;
    }>();
    const nextRegistrationId = useRef(0);
    const registrationsByTrackRef = useRef(new Map<number, { value: FfmpegAudioClip; unregister: () => void }>());

    // Unregister every clip key only when the loaded video file or host changes / unmounts.
    useEffect(() => {
        const registrationsByTrack = registrationsByTrackRef.current;
        return () => {
            for (const { unregister } of registrationsByTrack.values()) unregister();
            registrationsByTrack.clear();
        };
    }, [videoFile, host]);

    useEffect(() => {
        if (mode === 'disabled' || !videoFile || !host) return;

        const registerTrack = (trackIndex: number, codec?: string) => {
            let registration = registrationsByTrackRef.current.get(trackIndex);
            if (!registration) {
                const clipKey = `ffmpeg-audio-clip:${videoFile.id}:${trackIndex}:${++nextRegistrationId.current}`;
                const unregister = registerFfmpegAudioClipSource(clipKey, {
                    file: videoFile.file,
                    trackIndex,
                    clipAudio: host.clipAudio,
                });
                registration = {
                    value: { file: videoFile.file, trackIndex, clipKey },
                    unregister,
                };
                registrationsByTrackRef.current.set(trackIndex, registration);
                asbTrace('audio/clip', 'Registered FFmpeg audio clip source', {
                    fileId: videoFile.id,
                    trackIndex,
                    mode,
                    ...(codec ? { codec } : {}),
                });
            }

            const { value } = registration;
            setClip((current) =>
                current?.videoFile === videoFile &&
                current.host === host &&
                current.mode === mode &&
                current.targetTrackIndex === targetTrackIndex &&
                current.value === value
                    ? current
                    : { videoFile, host, mode, targetTrackIndex, value }
            );
        };

        if (mode === 'track') {
            if (targetTrackIndex !== undefined) registerTrack(targetTrackIndex);
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;

        void (async () => {
            try {
                const tracks = await probeAudioTracks(videoFile.file, signal);
                if (signal.aborted || !tracks.length) return;

                const selected =
                    targetTrackIndex !== undefined && targetTrackIndex >= 0 && targetTrackIndex < tracks.length
                        ? tracks[targetTrackIndex]
                        : defaultPlayableAudioTrack(tracks);
                if (!selected) return;
                registerTrack(selected.trackIndex, selected.codec);
            } catch (error) {
                if (signal.aborted) return;
                asbWarn('audio/clip', 'Failed to prepare FFmpeg audio clip source', { error });
            }
        })();

        return () => controller.abort();
    }, [mode, targetTrackIndex, videoFile, host]);

    if (mode === 'disabled' || !videoFile || !host) return;
    if (
        clip?.videoFile !== videoFile ||
        clip.host !== host ||
        clip.mode !== mode ||
        clip.targetTrackIndex !== targetTrackIndex
    ) {
        return;
    }
    return clip.value;
};
