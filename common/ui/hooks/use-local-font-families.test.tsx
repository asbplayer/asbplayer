import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLocalFontFamilies } from '@project/common/ui/hooks/use-local-font-families';

const queryFonts = vi.hoisted(() => {
    const query = vi.fn(async () => [{ family: 'Noto Sans' }, { family: 'Noto Sans' }, { family: 'Meiryo' }]);
    vi.stubGlobal('queryLocalFonts', query);
    return query;
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function FontPicker() {
    const { localFontFamilies, updateLocalFonts } = useLocalFontFamilies();
    return <button onClick={updateLocalFonts}>{localFontFamilies.join(',')}</button>;
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    root = createRoot(container);
    queryFonts.mockClear();
});

afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
});

afterAll(() => {
    vi.unstubAllGlobals();
});

async function renderPicker(state: PermissionState, visibility: DocumentVisibilityState = 'visible') {
    vi.stubGlobal('navigator', { permissions: { query: async () => ({ state }) } });
    const visibilityState = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility);
    await act(async () => root.render(<FontPicker />));
    return visibilityState;
}

it('waits for an explicit unlock when permission would prompt', async () => {
    await renderPicker('prompt');
    expect(queryFonts).not.toHaveBeenCalled();
    await act(async () => container.querySelector('button')!.click());
    expect(queryFonts).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('Noto Sans,Meiryo');
});

it('does not query local fonts when access is denied', async () => {
    await renderPicker('denied');
    expect(queryFonts).not.toHaveBeenCalled();
});

it('loads granted fonts on a visible page', async () => {
    await renderPicker('granted');
    expect(queryFonts).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('Noto Sans,Meiryo');
});

it('loads granted fonts once when a hidden page becomes visible', async () => {
    const visibility = await renderPicker('granted', 'hidden');
    expect(queryFonts).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(queryFonts).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('Noto Sans,Meiryo');
});
