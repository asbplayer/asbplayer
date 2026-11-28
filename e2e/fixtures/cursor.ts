/**
 * Demo recordings need a cursor because Playwright's mouse is invisible. Mounting it in every
 * frame follows the pointer into the picker iframe; the manual popover keeps it above dialogs.
 */
export function injectCursor() {
    let cursor: HTMLDivElement | null = null;
    let x = -100;
    let y = -100;

    const show = (element: HTMLDivElement) => {
        try {
            (element as HTMLDivElement & { showPopover?: () => void }).showPopover?.();
        } catch {
            // Older browsers use the z-index alone.
        }
    };

    // At document start the root element may not exist yet, and an SPA can replace the DOM,
    // so mount on first movement and remount if the element disappears.
    const render = () => {
        if (!document.documentElement) return;

        if (cursor === null || !cursor.isConnected) {
            cursor = document.createElement('div');
            cursor.id = 'asb-e2e-cursor';
            cursor.setAttribute('popover', 'manual');
            cursor.style.cssText =
                'position:fixed;left:-100px;top:-100px;right:auto;bottom:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;z-index:2147483647;pointer-events:none;';

            // Built as nodes instead of innerHTML: YouTube enforces Trusted Types, which
            // rejects string HTML assignments. The path is a pointer with a tail.
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('width', '22');
            svg.setAttribute('height', '26');
            svg.setAttribute('viewBox', '0 0 20 24');
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M2 2 L2 20 L6.7 15.3 L9.8 22 L13.1 20.5 L10.1 13.9 L16.5 13.9 Z');
            path.setAttribute('fill', '#fff');
            path.setAttribute('stroke', '#111');
            path.setAttribute('stroke-width', '1.5');
            path.setAttribute('stroke-linejoin', 'round');
            svg.append(path);
            cursor.append(svg);
            document.documentElement.append(cursor);
            show(cursor);
        }

        cursor.style.left = `${x}px`;
        cursor.style.top = `${y}px`;

        try {
            if (!cursor.matches(':popover-open')) show(cursor);
        } catch {
            show(cursor);
        }
    };

    addEventListener(
        'mousemove',
        (event) => {
            x = event.clientX - 2;
            y = event.clientY - 2;
            render();
        },
        true
    );
    addEventListener('mousedown', () => cursor && (cursor.style.opacity = '0.6'), true);
    addEventListener('mouseup', () => cursor && (cursor.style.opacity = '1'), true);
    addEventListener('DOMContentLoaded', render);
    render();
}
