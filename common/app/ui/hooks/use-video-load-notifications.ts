import { useEffect, useRef, useState } from 'react';
import { asbTrace } from '@project/common/log';
import type { RemuxedVideoPayload, TranscodedAudioPayload } from '@project/common';

const videoLoadNoticeDelayMs = 3_000;
const conversionNoticeDurationMs = 5_000;
const delayedNoticeMinimumDurationMs = 7_000;

/**
 * Time video startup from actual loading, including loading already underway on attachment.
 * Conversion feedback has one 5s window per active conversion, extended while open if video loading is slow.
 * A deferred loadstart must not start or restart that window.
 */
export const useVideoLoadNotifications = ({
    video,
    source,
    conversion,
    remux,
    deferLoadDetection,
}: {
    video: HTMLVideoElement | undefined;
    source: string;
    conversion: TranscodedAudioPayload;
    remux: RemuxedVideoPayload;
    deferLoadDetection: boolean;
}) => {
    const [load, setLoad] = useState<{
        video: HTMLVideoElement;
        source: string;
        delayed: boolean;
        ready: boolean;
        failed: boolean;
        loadNoticeMinimumElapsed: boolean;
    }>();
    const [conversionNotice, setConversionNotice] = useState<{
        video: HTMLVideoElement;
        source: string;
        noticeKey: string;
        expired: boolean;
    }>();
    const extendConversionRef = useRef<() => void>(undefined);
    // Fold the initial audio conversionId into the active remux notice so remux failure does not
    // flash a stale audio banner, while later manual audio track switches still show a new notice.
    const [absorbedAudio, setAbsorbedAudio] = useState<{
        readonly video: HTMLVideoElement | undefined;
        readonly source: string;
        readonly remuxId: number;
        readonly audioId?: number;
    }>();
    const remuxId = remux.state === 'on-demand' ? remux.remuxId : undefined;
    const conversionId = conversion.state === 'on-demand' ? conversion.conversionId : undefined;
    const matchingAbsorbed =
        absorbedAudio?.video === video && absorbedAudio?.source === source ? absorbedAudio : undefined;
    let noticeKey: string | undefined;
    if (remuxId !== undefined) {
        const absorbedForRemux = matchingAbsorbed?.remuxId === remuxId ? matchingAbsorbed.audioId : undefined;
        noticeKey =
            conversionId !== undefined && absorbedForRemux !== undefined && absorbedForRemux !== conversionId
                ? `audio:${conversionId}`
                : `remux:${remuxId}`;
    } else if (conversionId !== undefined && matchingAbsorbed?.audioId !== conversionId) {
        noticeKey = `audio:${conversionId}`;
    }

    useEffect(() => {
        setAbsorbedAudio((current) => {
            if (current && (current.video !== video || current.source !== source)) {
                return remuxId !== undefined ? { video, source, remuxId, audioId: conversionId } : undefined;
            }
            if (remuxId === undefined) return current;
            if (current?.remuxId === remuxId) {
                return current.audioId === undefined && conversionId !== undefined
                    ? { video, source, remuxId, audioId: conversionId }
                    : current;
            }
            return { video, source, remuxId, audioId: conversionId };
        });
    }, [video, source, remuxId, conversionId]);

    useEffect(() => {
        if (!video || !source || !noticeKey) {
            extendConversionRef.current = undefined;
            setConversionNotice(undefined);
            return;
        }
        let expired = false;
        const expire = () => {
            expired = true;
            setConversionNotice({ video, source, noticeKey, expired: true });
        };
        let conversionTimer = setTimeout(expire, conversionNoticeDurationMs);
        extendConversionRef.current = () => {
            if (expired) return;
            clearTimeout(conversionTimer);
            conversionTimer = setTimeout(expire, delayedNoticeMinimumDurationMs); // Extend an existing conversion notice, without reviving one that already expired.
        };
        setConversionNotice({ video, source, noticeKey, expired: false });
        return () => {
            clearTimeout(conversionTimer);
            extendConversionRef.current = undefined;
        };
    }, [video, source, noticeKey]);

    useEffect(() => {
        if (!video || !source) {
            setLoad(undefined);
            return;
        }
        let delayTimer: ReturnType<typeof setTimeout> | undefined;
        let minimumTimer: ReturnType<typeof setTimeout> | undefined;
        let delayed = false;
        let ready = false;
        let loadNoticeMinimumElapsed = false;
        const update = () => {
            // Once the first frame has loaded, later buffering is not a startup delay.
            ready ||= video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
            const failed = video.error !== null;
            if (ready || failed) clearTimeout(delayTimer);
            if (failed) clearTimeout(minimumTimer);
            setLoad({ video, source, delayed, ready, failed, loadNoticeMinimumElapsed });
        };
        if (deferLoadDetection) {
            // Waiting for an explicit user Play tap (e.g. iOS with Auto-Play Video Previews off) is not a slow load.
            update();
            video.addEventListener('error', update);
            return () => video.removeEventListener('error', update);
        }
        const loading = () => {
            clearTimeout(delayTimer);
            clearTimeout(minimumTimer);
            delayed = false;
            ready = false;
            loadNoticeMinimumElapsed = false;
            update();
            if (video.error) return;
            if (ready) return;
            delayTimer = setTimeout(() => {
                if (video.error || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
                    update();
                    return;
                }
                delayed = true;
                minimumTimer = setTimeout(() => {
                    loadNoticeMinimumElapsed = true;
                    update();
                }, delayedNoticeMinimumDurationMs);
                extendConversionRef.current?.();
                asbTrace('playback/video-player', 'Waiting for the browser to load the original video', {
                    readyState: video.readyState,
                    networkState: video.networkState,
                    videoWidth: video.videoWidth,
                    videoHeight: video.videoHeight,
                });
                update();
            }, videoLoadNoticeDelayMs);
        };
        if (
            video.networkState === HTMLMediaElement.NETWORK_LOADING ||
            video.networkState === HTMLMediaElement.NETWORK_IDLE ||
            video.readyState >= HTMLMediaElement.HAVE_METADATA
        ) {
            loading();
        } else {
            update(); // NETWORK_EMPTY before the first Play is deferred initialization, not a slow load.
        }
        video.addEventListener('loadstart', loading);
        video.addEventListener('loadeddata', update);
        video.addEventListener('canplay', update);
        video.addEventListener('error', update);
        return () => {
            clearTimeout(delayTimer);
            clearTimeout(minimumTimer);
            video.removeEventListener('loadstart', loading);
            video.removeEventListener('loadeddata', update);
            video.removeEventListener('canplay', update);
            video.removeEventListener('error', update);
        };
    }, [video, source, deferLoadDetection]);

    const current = load?.video === video && load?.source === source && !load?.failed;
    const conversionExpired =
        conversionNotice?.video === video &&
        conversionNotice?.source === source &&
        conversionNotice?.noticeKey === noticeKey &&
        conversionNotice.expired;
    return {
        loading: Boolean(current && load?.delayed && (!load.ready || !load.loadNoticeMinimumElapsed)),
        conversion: Boolean(current && noticeKey && !conversionExpired),
    };
};
