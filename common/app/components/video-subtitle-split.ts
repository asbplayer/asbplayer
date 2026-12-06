import { useEffect, useState } from 'react';
import { VideoSubtitleSplitBehavior } from '@project/common/settings';

interface ResolveVideoSubtitleSplitLayoutArgs {
    behavior: VideoSubtitleSplitBehavior;
    persistedWidth?: number;
    autoWidth?: number;
}

interface CalculateSubtitlePlayerMinResizeWidthArgs {
    windowWidth: number;
    playerHeight: number;
    videoAspectRatio?: number;
    minSubtitleWidth: number;
    maxResizeWidth: number;
}

interface CalculateStackedPortraitVideoHeightArgs {
    windowWidth: number;
    playerHeight: number;
    videoAspectRatio?: number;
}

const defaultPortraitVideoAspectRatio = 16 / 9;
const maxPortraitVideoHeightFraction = 0.45;
const minPortraitVideoHeightPx = 180;

export function clampSubtitlePlayerWidth(width: number, minWidth: number, maxWidth: number) {
    return Math.min(maxWidth, Math.max(minWidth, width));
}

export function calculateSubtitlePlayerMinResizeWidth({
    windowWidth,
    playerHeight,
    videoAspectRatio,
    minSubtitleWidth,
    maxResizeWidth,
}: CalculateSubtitlePlayerMinResizeWidthArgs) {
    if (!videoAspectRatio || videoAspectRatio <= 0 || playerHeight <= 0 || maxResizeWidth <= minSubtitleWidth) {
        return minSubtitleWidth;
    }

    // Width where the video fills playerHeight flush with the display. Shrinking the list further only adds pillarbox bars.
    const flushVideoWidth = Math.round(playerHeight * videoAspectRatio);
    const aspectFitMinWidth = windowWidth - flushVideoWidth;
    return Math.min(maxResizeWidth, Math.max(minSubtitleWidth, aspectFitMinWidth));
}

export function calculateStackedPortraitVideoHeight({
    windowWidth,
    playerHeight,
    videoAspectRatio,
}: CalculateStackedPortraitVideoHeightArgs) {
    const ratio = videoAspectRatio && videoAspectRatio > 0 ? videoAspectRatio : defaultPortraitVideoAspectRatio;
    const aspectFitHeight = Math.round(windowWidth / ratio);
    const maxHeight = Math.max(minPortraitVideoHeightPx, Math.round(playerHeight * maxPortraitVideoHeightFraction));
    return Math.min(playerHeight, Math.min(aspectFitHeight, maxHeight));
}

export function resolveVideoSubtitleSplitLayout({
    behavior,
    persistedWidth,
    autoWidth,
}: ResolveVideoSubtitleSplitLayoutArgs) {
    if (behavior === VideoSubtitleSplitBehavior.rememberSplitPosition) {
        return persistedWidth;
    }

    return autoWidth;
}

export function useVideoAspectRatio(videoFileUrl: string | undefined, enabled: boolean) {
    const [videoAspectRatio, setVideoAspectRatio] = useState<number>();

    useEffect(() => {
        setVideoAspectRatio(undefined);

        if (!enabled || !videoFileUrl) {
            return;
        }

        const video = document.createElement('video');
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
            if (video.videoWidth > 0 && video.videoHeight > 0) {
                setVideoAspectRatio(video.videoWidth / video.videoHeight);
            }
        };
        video.src = videoFileUrl;

        return () => {
            video.onloadedmetadata = null;
            video.removeAttribute('src');
            video.load();
        };
    }, [videoFileUrl, enabled]);

    return videoAspectRatio;
}
