import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type {
    CustomFieldRenderSession,
    Diagnostic,
    ExprContext,
    FieldMap,
} from '@project/common/custom-field-template';

export interface RenderedCustomFields {
    readonly values: Record<string, string>;
    readonly diagnostics: Record<string, readonly Diagnostic[]>;
    /** Context values that were empty, so an effectful call was skipped. */
    readonly unresolved: Record<string, readonly string[]>;
    /** Per field: present while that field's render is in flight. */
    readonly pending: Readonly<Record<string, true>>;
    /** Per field: not rendered yet because it may have side effects. */
    readonly deferred: Readonly<Record<string, true>>;
    readonly forceRender: (name: string) => void;
}

interface Options {
    /** Owned by the host, one per mined card. */
    readonly session: CustomFieldRenderSession;
    /** Field name to template source. Fields without a source are manual and are ignored. */
    readonly templates: FieldMap<string | undefined>;
    readonly context: ExprContext;
}

/**
 * Subscribes React to a session. The session owns rendering and scheduling.
 */
export function useRenderedCustomFields({ session, templates, context }: Options): RenderedCustomFields {
    const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);

    useEffect(() => {
        session.update({ templates, context });
    }, [session, templates, context]);

    const forceRender = useCallback((name: string) => session.forceRender(name), [session]);

    return useMemo(() => ({ ...snapshot, forceRender }), [snapshot, forceRender]);
}
