import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AnkiDialog from '@project/common/ui/components/AnkiDialog';
import { Anki } from '@project/common/integrations/anki';
import { CustomFieldRenderSession } from '@project/common/custom-field-template';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import { defaultSettings } from '@project/common/settings/settings-provider';
import type { AnkiSettings } from '@project/common/settings';
import type { CardModel, Fetcher } from '@project/common';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import { createTheme } from '@project/common/ui/theme';

vi.mock('react-i18next', () => ({
    Trans: ({ children }: { children?: React.ReactNode }) => children ?? null,
    useTranslation: () => ({ t: (key: string) => key }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settings: AnkiSettings = {
    ...defaultSettings,
    customAnkiFields: { Hint: 'Hint' },
    customAnkiFieldSettings: {
        Hint: { order: 10, display: true, template: '{{ replace card_word "a" "b" }}' },
    },
};

const card: CardModel = {
    subtitle: {
        text: '猫',
        start: 1000,
        end: 2000,
        originalStart: 1000,
        originalEnd: 2000,
        track: 0,
    },
    surroundingSubtitles: [],
    subtitleFileName: 'episode.srt',
    mediaTimestamp: 1000,
    customFieldOverrides: { Hint: 'override' },
};

describe('AnkiDialog overridden templates', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        window.matchMedia = vi.fn().mockReturnValue({
            matches: false,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        });
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.restoreAllMocks();
    });

    it('does not render a template while an override is active, and renders after clearing it', async () => {
        const replaceSpy = vi.spyOn(expressionFunctions.replace, 'call');
        const session = new CustomFieldRenderSession();
        const fetcher: Fetcher = {
            fetch: vi.fn(async (_url, body) => ({
                result: (body as { action?: string }).action === 'version' ? 6 : [],
                error: null,
            })),
        };

        await act(async () => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <AnkiDialog
                        open
                        disabled={false}
                        card={card}
                        settings={settings}
                        anki={new Anki(settings, fetcher)}
                        customFieldSession={session}
                        onProceed={vi.fn(async () => {})}
                        onCancel={vi.fn()}
                        onCopyImageToClipboard={vi.fn()}
                        mp3Encoder={vi.fn(async () => new Blob())}
                    />
                </ThemeProvider>
            );
        });

        expect(replaceSpy).not.toHaveBeenCalled();

        const revert = document.body.querySelector<HTMLButtonElement>('button[title="action.revert"]');
        expect(revert).not.toBeNull();

        await act(async () => {
            revert!.click();
        });

        await vi.waitFor(() => expect(replaceSpy).toHaveBeenCalledTimes(1));
    });

    it('shows the toolbar settings error badge for a hidden field with a compile error', async () => {
        const hiddenSettings: AnkiSettings = {
            ...settings,
            customAnkiFields: { Context: 'Context' },
            customAnkiFieldSettings: {
                Context: { order: 10, display: false, template: '{{ prompt "x" }}' },
            },
        };
        const session = new CustomFieldRenderSession();
        const fetcher: Fetcher = {
            fetch: vi.fn(async (_url, body) => ({
                result: (body as { action?: string }).action === 'version' ? 6 : [],
                error: null,
            })),
        };

        await act(async () => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <AnkiDialog
                        open
                        disabled={false}
                        card={{ ...card, customFieldOverrides: undefined }}
                        settings={hiddenSettings}
                        anki={new Anki(hiddenSettings, fetcher)}
                        customFieldSession={session}
                        onProceed={vi.fn(async () => {})}
                        onCancel={vi.fn()}
                        onOpenSettings={vi.fn()}
                        onCopyImageToClipboard={vi.fn()}
                        mp3Encoder={vi.fn(async () => new Blob())}
                    />
                </ThemeProvider>
            );
        });

        await vi.waitFor(() => {
            const badge = document.body.querySelector<HTMLElement>('.MuiBadge-badge');
            expect(badge?.textContent).toBe('!');
            expect(badge?.classList.contains('MuiBadge-invisible')).toBe(false);
        });
    });

    it('does not show the toolbar settings error badge for a hidden unmapped field', async () => {
        const hiddenUnmappedSettings: AnkiSettings = {
            ...settings,
            customAnkiFields: { Context: '' },
            customAnkiFieldSettings: {
                Context: { order: 10, display: false, template: '{{ prompt "x" }}' },
            },
        };
        const session = new CustomFieldRenderSession();
        const fetcher: Fetcher = {
            fetch: vi.fn(async (_url, body) => ({
                result: (body as { action?: string }).action === 'version' ? 6 : [],
                error: null,
            })),
        };

        await act(async () => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <AnkiDialog
                        open
                        disabled={false}
                        card={{ ...card, customFieldOverrides: undefined }}
                        settings={hiddenUnmappedSettings}
                        anki={new Anki(hiddenUnmappedSettings, fetcher)}
                        customFieldSession={session}
                        onProceed={vi.fn(async () => {})}
                        onCancel={vi.fn()}
                        onOpenSettings={vi.fn()}
                        onCopyImageToClipboard={vi.fn()}
                        mp3Encoder={vi.fn(async () => new Blob())}
                    />
                </ThemeProvider>
            );
        });

        await vi.waitFor(() => {
            const badge = document.body.querySelector<HTMLElement>('.MuiBadge-badge');
            expect(badge?.classList.contains('MuiBadge-invisible')).toBe(true);
        });
    });
});
