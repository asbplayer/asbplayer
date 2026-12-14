import { useCallback, useEffect, useRef, useState } from 'react';
import type { GenericPageConfig, GlobalStateProvider } from '@project/common/global-state';
import {
    removeGenericPageConfigForHost,
    setGenericPageConfigForHost,
} from '@project/common/global-state/generic-pages';
import { asbError } from '@project/common/util/log';

/**
 * Generic page configs from global state, kept in sync with changes from other contexts such as the
 * in-page subtitle picker. `pages` is undefined until the initial load completes.
 *
 * Edits are applied optimistically and written one host at a time, in order, so they never overwrite
 * other hosts. Once queued writes settle the configs are reloaded from storage, which stays authoritative.
 */
export default function useGenericPages(globalStateProvider: GlobalStateProvider | undefined) {
    const [pages, setPages] = useState<Record<string, GenericPageConfig>>();
    const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
    const pendingWritesRef = useRef(0);

    const load = useCallback(async () => {
        if (!globalStateProvider) return;
        try {
            const { genericSubtitleParser } = await globalStateProvider.get(['genericSubtitleParser']);
            setPages(genericSubtitleParser.pages);
        } catch (error) {
            asbError('settings/pages', 'Failed to load generic page settings:', error);
        }
    }, [globalStateProvider]);

    useEffect(() => {
        if (!globalStateProvider) return;
        setPages(undefined);
        void load();
        return globalStateProvider.onUpdated((state) => {
            // While writes are queued an update can predate the latest edit, and the reload after they settle covers it
            if (state.genericSubtitleParser === undefined || pendingWritesRef.current > 0) return;
            setPages(state.genericSubtitleParser.pages);
        });
    }, [globalStateProvider, load]);

    const enqueueWrite = useCallback(
        (write: (provider: GlobalStateProvider) => Promise<void>) => {
            if (!globalStateProvider) return;
            pendingWritesRef.current += 1;
            writeQueueRef.current = writeQueueRef.current
                .then(() => write(globalStateProvider))
                .catch((error) => asbError('settings/pages', 'Failed to save generic page settings:', error))
                .finally(() => {
                    pendingWritesRef.current -= 1;
                    if (pendingWritesRef.current === 0) void load();
                });
        },
        [globalStateProvider, load]
    );

    const updatePage = useCallback(
        (host: string, config: GenericPageConfig) => {
            setPages((current) => current && { ...current, [host]: config });
            enqueueWrite((provider) => setGenericPageConfigForHost(provider, host, config));
        },
        [enqueueWrite]
    );

    const removePage = useCallback(
        (host: string) => {
            setPages((current) => {
                if (current === undefined) return current;
                const next = { ...current };
                delete next[host];
                return next;
            });
            enqueueWrite((provider) => removeGenericPageConfigForHost(provider, host));
        },
        [enqueueWrite]
    );

    return { pages, updatePage, removePage };
}
