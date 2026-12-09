import {
    ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS,
    ASB_SUBTITLE_CONTAINER_TOP_CLASS,
    ASB_SUBTITLE_COPY_CUE_ATTRIBUTE,
    ASB_TOKEN_ACTION_ATTRIBUTE,
    elementForNode,
} from '@project/common/annotations/dom-annotations';
import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';

const overlaySelector = `.${ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS}, .${ASB_SUBTITLE_CONTAINER_TOP_CLASS}`;
const primaryMouseButtonMask = 1;

// Video bindings in the same content script share one document-level listener and drag state.
const activeBindings = new Set<EmbyJellyfinBindingBehavior>();
let unbindSubtitleSelection: (() => void) | undefined;

export class EmbyJellyfinBindingBehavior extends DefaultPageBindingBehavior {
    override readonly name = 'emby-jellyfin';

    override bind(): void {
        unbindSubtitleSelection ??= bindSubtitleSelection(document);
        activeBindings.add(this);
    }

    override unbind(): void {
        if (!activeBindings.delete(this) || activeBindings.size) return;
        unbindSubtitleSelection?.();
        unbindSubtitleSelection = undefined;
    }
}

function bindSubtitleSelection(document: Document): () => void {
    const controller = new AbortController();
    const capture = { capture: true, passive: true, signal: controller.signal };
    let drag: { pointerId: number; cue: Element; overlay: Element } | undefined;
    const clearDrag = () => {
        drag = undefined;
    };

    document.addEventListener(
        'pointerdown',
        (event) => {
            if (event.pointerType !== 'mouse') return;
            clearDrag();
            if (event.button !== 0) return;

            const target = event.composedPath()[0];
            const element = target instanceof Node ? elementForNode(target) : null;
            if (element?.closest(`[${ASB_TOKEN_ACTION_ATTRIBUTE}]`)) return;

            const cue = element?.closest(`[${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}]`);
            const overlay = cue?.closest(overlaySelector);
            if (cue && overlay) drag = { pointerId: event.pointerId, cue, overlay };
        },
        capture
    );

    document.addEventListener(
        'pointermove',
        (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            if (
                !(event.buttons & primaryMouseButtonMask) ||
                !drag.overlay.isConnected ||
                !drag.overlay.contains(drag.cue)
            ) {
                clearDrag();
                return;
            }

            // Jellyfin's document listener can focus the Pause button and freeze native selection mid-drag.
            event.stopPropagation();
        },
        capture
    );

    const endDrag = (event: PointerEvent) => {
        if (drag?.pointerId === event.pointerId) clearDrag();
    };
    document.addEventListener('pointerup', endDrag, capture);
    document.addEventListener('pointercancel', endDrag, capture);
    document.defaultView?.addEventListener('blur', clearDrag, { signal: controller.signal });

    return () => {
        controller.abort();
        clearDrag();
    };
}
