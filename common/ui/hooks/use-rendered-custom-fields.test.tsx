import { afterEach, beforeEach, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { RenderedCustomFields } from '@project/common/ui/hooks/use-rendered-custom-fields';
import { useRenderedCustomFields } from '@project/common/ui/hooks/use-rendered-custom-fields';
import type { ExprContext, FieldMap as FieldMapType } from '@project/common/custom-field-template';
import { CustomFieldRenderSession, FieldMap } from '@project/common/custom-field-template';
import { exprContext } from '@project/common/custom-field-template/test-context';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let latest: RenderedCustomFields | undefined;
let session: CustomFieldRenderSession;

interface HarnessProps {
    templates: FieldMapType<string | undefined>;
    context: ExprContext;
}

const Harness = (props: HarnessProps) => {
    latest = useRenderedCustomFields({ session, ...props });

    return (
        <output>
            {JSON.stringify({
                fields: latest.fields,
                pending: latest.pending,
                deferred: latest.deferred,
            })}
        </output>
    );
};

const displayed = () => JSON.parse(container.textContent!);

const show = async (templates: Record<string, string | undefined>, values: Partial<ExprContext>) => {
    await act(async () =>
        root.render(
            <Harness templates={FieldMap.fromRecord<string | undefined>(templates)} context={exprContext(values)} />
        )
    );
};

beforeEach(() => {
    session = new CustomFieldRenderSession();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

it('renders templated fields through the session', async () => {
    await show({ templated: '{{ card_word }}', manual: undefined }, { card_word: 'cat' });

    expect(displayed()).toMatchObject({
        fields: { templated: { value: 'cat', diagnostics: [], unresolved: [] } },
        pending: {},
        deferred: {},
    });
});

it('renders again when the context changes', async () => {
    await show({ templated: '{{ card_word }}' }, { card_word: 'cat' });
    await show({ templated: '{{ card_word }}' }, { card_word: 'dog' });

    expect(displayed().fields).toEqual({ templated: { value: 'dog', diagnostics: [], unresolved: [] } });
});

it('force renders on request', async () => {
    await show({ templated: '{{ card_word }}' }, { card_word: 'cat' });

    await act(async () => latest!.forceRender('templated'));

    expect(displayed()).toMatchObject({
        fields: { templated: { value: 'cat', diagnostics: [], unresolved: [] } },
        pending: {},
    });
});
