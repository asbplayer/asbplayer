import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useLatestAsync } from '@project/common/app/ui/hooks/use-latest-async';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('useLatestAsync', () => {
    it('applies only the latest result and ignores stale errors', async () => {
        let latest!: ReturnType<typeof useLatestAsync>;
        const Harness = () => {
            latest = useLatestAsync();
            return null;
        };
        await act(async () => root.render(<Harness />));

        const first = deferred<number>();
        const second = deferred<number>();
        const onResult = vi.fn();
        const onError = vi.fn();

        let firstRun!: Promise<void>;
        let secondRun!: Promise<void>;
        await act(async () => {
            firstRun = latest.run(() => first.promise, onResult, onError);
            secondRun = latest.run(() => second.promise, onResult, onError);
            first.reject(new Error('stale'));
            await firstRun;
            second.resolve(2);
            await secondRun;
        });

        expect(onError).not.toHaveBeenCalled();
        expect(onResult).toHaveBeenCalledOnce();
        expect(onResult).toHaveBeenCalledWith(2);
    });

    it('ignores results and errors after invalidation', async () => {
        let latest!: ReturnType<typeof useLatestAsync>;
        const Harness = () => {
            latest = useLatestAsync();
            return null;
        };
        await act(async () => root.render(<Harness />));

        const request = deferred<number>();
        const onResult = vi.fn();
        const onError = vi.fn();
        let run!: Promise<void>;
        await act(async () => {
            run = latest.run(() => request.promise, onResult, onError);
            latest.invalidate();
            request.resolve(1);
            await run;
        });

        expect(onResult).not.toHaveBeenCalled();
        expect(onError).not.toHaveBeenCalled();
    });

    it('ignores results after unmount', async () => {
        let latest!: ReturnType<typeof useLatestAsync>;
        const Harness = () => {
            latest = useLatestAsync();
            return null;
        };
        await act(async () => root.render(<Harness />));

        const request = deferred<number>();
        const onResult = vi.fn();
        let run!: Promise<void>;
        await act(async () => {
            run = latest.run(() => request.promise, onResult);
            root.unmount();
            request.resolve(1);
            await run;
        });

        expect(onResult).not.toHaveBeenCalled();
    });
});
