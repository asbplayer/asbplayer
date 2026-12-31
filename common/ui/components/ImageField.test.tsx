import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { MediaFragmentErrorCode } from '@project/common/model';
import type { MediaFragment } from '@project/common/media-fragment';
import ImageField from '@project/common/ui/components/ImageField';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@project/common/ui/hooks/use-image-data', () => ({
    useImageData: () => ({ dataUrl: '', width: 0, height: 0 }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const theme = createTheme();

const fakeImage = (error?: MediaFragmentErrorCode) =>
    ({
        name: 'episode_1000.jpeg',
        extension: 'jpeg',
        animated: false,
        canChangeTimestamp: true,
        error,
    }) as unknown as MediaFragment;

describe('ImageField', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    const renderField = (image: MediaFragment, helperText?: string) => {
        act(() => {
            root.render(
                <ThemeProvider theme={theme}>
                    <ImageField
                        image={image}
                        onViewImage={vi.fn()}
                        onCopyImageToClipboard={vi.fn()}
                        copyEnabled={true}
                        helperText={helperText}
                    />
                </ThemeProvider>
            );
        });
    };

    it('shows fallback helper text while keeping the field enabled when there is no image error', () => {
        renderField(fakeImage(), 'ankiDialog.videoClipUnsupported');

        expect(container.textContent).toContain('ankiDialog.videoClipUnsupported');
        expect(container.querySelector<HTMLInputElement>('input')?.disabled).toBe(false);
    });

    it('prioritizes image error helper text and disables the field when capture failed or file link was lost', () => {
        renderField(fakeImage(MediaFragmentErrorCode.fileLinkLost), 'ankiDialog.videoClipUnsupported');

        expect(container.textContent).toContain('ankiDialog.imageFileLinkLost');
        expect(container.textContent).not.toContain('ankiDialog.videoClipUnsupported');
        expect(container.querySelector<HTMLInputElement>('input')?.disabled).toBe(true);
    });
});
