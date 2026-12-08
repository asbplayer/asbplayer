import { VideoSubtitleSplitBehavior } from '@project/common/settings';
import {
    calculateStackedPortraitVideoHeight,
    calculateSubtitlePlayerMinResizeWidth,
    clampSubtitlePlayerWidth,
    resolveVideoSubtitleSplitLayout,
} from '@project/common/app/components/video-subtitle-split';
import { expect, it } from 'vitest';

it('uses the saved split width in remember mode', () => {
    expect(
        resolveVideoSubtitleSplitLayout({
            behavior: VideoSubtitleSplitBehavior.rememberSplitPosition,
            persistedWidth: 420,
            autoWidth: 300,
        })
    ).toBe(420);
});

it('leaves the width unchanged in remember mode when nothing has been saved', () => {
    expect(
        resolveVideoSubtitleSplitLayout({
            behavior: VideoSubtitleSplitBehavior.rememberSplitPosition,
            autoWidth: 300,
        })
    ).toBeUndefined();
});

it('ignores saved width in auto-maximize mode', () => {
    expect(
        resolveVideoSubtitleSplitLayout({
            behavior: VideoSubtitleSplitBehavior.autoMaximizeVideo,
            persistedWidth: 420,
            autoWidth: 300,
        })
    ).toBe(300);
});

it('clamps split width to the current bounds', () => {
    expect(clampSubtitlePlayerWidth(150, 200, 500)).toBe(200);
    expect(clampSubtitlePlayerWidth(600, 200, 500)).toBe(500);
});

it('uses the aspect-fit flush width as min resize width when wider than the absolute minimum', () => {
    // 852x393 viewport with 4:3 video -> flush video width is 524px, leaving 328px for subtitles.
    expect(
        calculateSubtitlePlayerMinResizeWidth({
            windowWidth: 852,
            playerHeight: 393,
            videoAspectRatio: 4 / 3,
            minSubtitleWidth: 200,
            maxResizeWidth: 552,
        })
    ).toBe(328);
});

it('keeps the absolute minimum when the video needs more space than remains', () => {
    // 800x393 viewport with 16:9 video -> flush video width is 699px, leaving 101px (< 150px absolute min).
    expect(
        calculateSubtitlePlayerMinResizeWidth({
            windowWidth: 800,
            playerHeight: 393,
            videoAspectRatio: 16 / 9,
            minSubtitleWidth: 150,
            maxResizeWidth: 500,
        })
    ).toBe(150);
});

it('caps the aspect-fit minimum at maxResizeWidth for tall/vertical videos', () => {
    // 852x393 viewport with 9:16 video -> flush video width is 221px, leaving 631px (> 552px max).
    expect(
        calculateSubtitlePlayerMinResizeWidth({
            windowWidth: 852,
            playerHeight: 393,
            videoAspectRatio: 9 / 16,
            minSubtitleWidth: 200,
            maxResizeWidth: 552,
        })
    ).toBe(552);
});

it('falls back to the absolute minimum when aspect ratio is unavailable or viewport is too narrow', () => {
    expect(
        calculateSubtitlePlayerMinResizeWidth({
            windowWidth: 852,
            playerHeight: 393,
            videoAspectRatio: undefined,
            minSubtitleWidth: 200,
            maxResizeWidth: 552,
        })
    ).toBe(200);
    expect(
        calculateSubtitlePlayerMinResizeWidth({
            windowWidth: 393,
            playerHeight: 750,
            videoAspectRatio: 4 / 3,
            minSubtitleWidth: 200,
            maxResizeWidth: 93,
        })
    ).toBe(200);
});

it('sizes stacked portrait video flush to its aspect ratio and caps tall videos to preserve subtitle list space', () => {
    // 16:9 video on 393x742 portrait viewport -> flush height 221px.
    expect(
        calculateStackedPortraitVideoHeight({
            windowWidth: 393,
            playerHeight: 742,
            videoAspectRatio: 16 / 9,
        })
    ).toBe(221);
    // 4:3 video -> flush height 295px (< 45% cap of 334px).
    expect(
        calculateStackedPortraitVideoHeight({
            windowWidth: 393,
            playerHeight: 742,
            videoAspectRatio: 4 / 3,
        })
    ).toBe(295);
    // Vertical 9:16 video -> capped at 45% (334px) so subtitle list remains usable below.
    expect(
        calculateStackedPortraitVideoHeight({
            windowWidth: 393,
            playerHeight: 742,
            videoAspectRatio: 9 / 16,
        })
    ).toBe(334);
    // Falls back to 16:9 before metadata loads.
    expect(
        calculateStackedPortraitVideoHeight({
            windowWidth: 393,
            playerHeight: 742,
            videoAspectRatio: undefined,
        })
    ).toBe(221);
});
