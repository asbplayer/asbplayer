import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type {
    CustomFieldRenderSession,
    ExprContext,
    FieldMap,
    RenderedCustomField,
} from '@project/common/custom-field-template';

export interface RenderedCustomFields {
    readonly fields: Readonly<Record<string, RenderedCustomField>>;
    /** Per field: present while that field's render is scheduled or in flight. */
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
