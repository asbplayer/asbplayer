import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useDoubleTapSeek } from '@project/common/app/ui/hooks/use-double-tap-seek';
import type { DoubleTapSeekIndicator } from '@project/common/app/ui/hooks/use-double-tap-seek';

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const screenRect = { left: 0, width: 400 };

interface DeferredSeek {
    targetMs: number;
    resolve: (confirmedMs: number | undefined) => void;
    reject: (error: unknown) => void;
}

describe('useDoubleTapSeek', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
        vi.useRealTimers();
    });

    const mount = (initialEnabled = true, initialTimeMs = 10_000) => {
        let currentTimeMs: number | undefined = initialTimeMs;
        const singleTaps: number[] = [];
        const errors: unknown[] = [];
        const seeks: DeferredSeek[] = [];
        let latestTap: ((clientX: number, rect: { left: number; width: number }) => void) | undefined;
        let latestIndicator: DoubleTapSeekIndicator | undefined;

        function Harness({ enabled }: { enabled: boolean }) {
            const { handleTap, indicator } = useDoubleTapSeek({
                enabled,
                seekDurationMs: 3000,
                getCurrentTimeMs: () => currentTimeMs,
                seek: (targetMs) =>
                    new Promise<number | undefined>((resolve, reject) => {
                        seeks.push({ targetMs, resolve, reject });
                    }),
                onSingleTap: () => singleTaps.push(Date.now()),
                onError: (error) => errors.push(error),
            });
            latestTap = handleTap;
            latestIndicator = indicator;
            return null;
        }

        const render = (enabled: boolean) => {
            act(() => {
                root.render(<Harness enabled={enabled} />);
            });
        };
        render(initialEnabled);

        return {
            render,
            setTime: (ms: number | undefined) => {
                currentTimeMs = ms;
            },
            tap: (clientX: number) => act(() => latestTap?.(clientX, screenRect)),
            resolveSeek: async (index: number, confirmedMs: number | undefined) => {
                await act(async () => {
                    if (confirmedMs !== undefined) currentTimeMs = confirmedMs;
                    seeks[index].resolve(confirmedMs);
                    await Promise.resolve();
                });
            },
            singleTaps,
            errors,
            seeks,
            indicator: () => latestIndicator,
        };
    };

    it('handles center taps immediately and delays single edge taps before toggling', () => {
        const harness = mount(true);

        harness.tap(200);
        expect(harness.singleTaps).toHaveLength(1);
        expect(harness.seeks).toEqual([]);

        harness.tap(50);
        expect(harness.singleTaps).toHaveLength(1);
        act(() => void vi.advanceTimersByTime(250));
        expect(harness.singleTaps).toHaveLength(2);
        expect(harness.seeks).toEqual([]);
    });

    it('only displays and accumulates confirmed seek deltas during a burst', async () => {
        const harness = mount(true, 10_000);

        // Double tap left (50 / 400 = 12.5%) — indicator stays hidden until seek confirms
        harness.tap(50);
        act(() => void vi.advanceTimersByTime(100));
        harness.tap(60);

        expect(harness.singleTaps).toEqual([]);
        expect(harness.seeks.map((s) => s.targetMs)).toEqual([7000]);
        expect(harness.indicator()).toBeUndefined();

        // First seek confirms clamped to -1.5s
        await harness.resolveSeek(0, 8500);
        expect(harness.indicator()).toEqual({ side: 'left', deltaMs: -1500 });

        // Rapid 3rd tap continues burst; unconfirmed tap does not change displayed delta
        act(() => void vi.advanceTimersByTime(200));
        harness.tap(55);
        expect(harness.seeks.map((s) => s.targetMs)).toEqual([7000, 5500]);
        expect(harness.indicator()).toEqual({ side: 'left', deltaMs: -1500 });

        // Confirming -3s accumulates to -4.5s
        await harness.resolveSeek(1, 5500);
        expect(harness.indicator()).toEqual({ side: 'left', deltaMs: -4500 });

        // Burst clears after inactivity
        act(() => void vi.advanceTimersByTime(650));
        expect(harness.indicator()).toBeUndefined();
        expect(harness.singleTaps).toEqual([]);
    });

    it('supersedes overlapping in-flight seeks and ignores zero/wrong-direction confirmations', async () => {
        const harness = mount(true, 10_000);

        harness.tap(360);
        act(() => void vi.advanceTimersByTime(100));
        harness.tap(360);
        // Tap again while first seek is still pending -> accumulates target from 13s to 16s
        harness.tap(360);
        expect(harness.seeks.map((s) => s.targetMs)).toEqual([13_000, 16_000]);

        // Stale first seek resolving is ignored
        await harness.resolveSeek(0, 13_000);
        expect(harness.indicator()).toBeUndefined();

        // Latest seek resolves at 16s -> full +6s delta from origin 10s
        await harness.resolveSeek(1, 16_000);
        expect(harness.indicator()).toEqual({ side: 'right', deltaMs: 6000 });

        // Subsequent seek clamped to zero movement is ignored
        harness.tap(360);
        await harness.resolveSeek(2, 16_000);
        expect(harness.indicator()).toEqual({ side: 'right', deltaMs: 6000 });
    });

    it('clears pending taps and active bursts when disabled or unmounted', async () => {
        const harness = mount(true, 10_000);

        harness.tap(50);
        harness.render(false);
        act(() => void vi.advanceTimersByTime(250));
        expect(harness.singleTaps).toEqual([]);

        // While disabled, taps pass straight through to onSingleTap
        harness.tap(40);
        harness.tap(40);
        expect(harness.singleTaps).toHaveLength(2);
        expect(harness.seeks).toEqual([]);

        // Re-enable, start a burst, then disable before the in-flight seek settles
        harness.render(true);
        harness.tap(40);
        act(() => void vi.advanceTimersByTime(100));
        harness.tap(40);
        harness.render(false);
        await harness.resolveSeek(0, 7000);
        expect(harness.indicator()).toBeUndefined();

        act(() => root.unmount());
        act(() => void vi.advanceTimersByTime(1000));
        expect(harness.singleTaps).toHaveLength(2);
    });
});
