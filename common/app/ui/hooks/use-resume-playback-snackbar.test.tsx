import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useResumePlaybackSnackbar } from '@project/common/app/ui/hooks/use-resume-playback-snackbar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Props {
    audioReady: boolean;
    onDismiss: () => void;
    subtitlesReady: boolean;
    blocked: boolean;
}

const Harness = ({ audioReady, onDismiss, subtitlesReady, blocked }: Props) => {
    const [position, setPosition] = useState<number | undefined>(600_000);
    const snackbar = useResumePlaybackSnackbar({
        position,
        audioReady,
        subtitlesReady,
        blocked,
        onDismiss: () => {
            setPosition(undefined);
            onDismiss();
        },
    });
    return (
        <button
            data-open={snackbar.open}
            data-position={position}
            onClick={snackbar.close}
            onMouseEnter={snackbar.onMouseEnter}
            onMouseLeave={snackbar.onMouseLeave}
        />
    );
};

let root: Root;
let container: HTMLDivElement;
let onDismiss: Mock;
const render = async (audioReady = false, subtitlesReady = true, blocked = false) => {
    await act(async () =>
        root.render(
            <Harness audioReady={audioReady} onDismiss={onDismiss} subtitlesReady={subtitlesReady} blocked={blocked} />
        )
    );
};
const advance = async (ms: number) => {
    await act(async () => vi.advanceTimersByTimeAsync(ms));
};
const button = () => container.querySelector('button')!;

beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    onDismiss = vi.fn();
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
});

it('retains a timed-out resume offer while audio is pending and reopens when audio is ready', async () => {
    await render(false);
    await advance(6_000);
    expect(button().dataset.open).toBe('false');
    expect(onDismiss).not.toHaveBeenCalled();

    await render(true);
    expect(button().dataset.open).toBe('true');

    await advance(6_000);
    expect(button().dataset.open).toBe('false');
    expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('waits for both audio and subtitles before dismissing on timeout', async () => {
    await render(true, false);
    await advance(6_000);
    expect(button().dataset.open).toBe('false');
    expect(onDismiss).not.toHaveBeenCalled();

    await render(true, true);
    expect(button().dataset.open).toBe('true');

    await advance(6_000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('hides the snackbar without dismissing while blocked by the picker', async () => {
    await render(true, true, true);
    expect(button().dataset.open).toBe('false');
    await advance(6_000);
    expect(onDismiss).not.toHaveBeenCalled();

    await render(true, true, false);
    expect(button().dataset.open).toBe('true');
});
