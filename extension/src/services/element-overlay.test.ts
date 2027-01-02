import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
    ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS,
    ASB_TOKEN_CONTAINER_CLASS,
} from '@project/common/annotations/dom-annotations';
import { selectTokenInRoot } from '@project/common/annotations/dom-token-selection';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';

describe('CachingElementOverlay fullscreen transitions', () => {
    let fullscreenElement: Element | null;

    beforeEach(() => {
        fullscreenElement = null;
        Object.defineProperty(document, 'fullscreenElement', {
            configurable: true,
            get: () => fullscreenElement,
        });
    });

    afterEach(() => {
        document.body.replaceChildren();
        document.body.className = '';
        document.body.removeAttribute('tabindex');
        delete (document as unknown as { fullscreenElement?: Element | null }).fullscreenElement;
        delete (document as unknown as { elementFromPoint?: typeof document.elementFromPoint }).elementFromPoint;
    });

    it('keeps host body attributes unchanged and scopes token focus to the overlay', () => {
        document.body.className = 'host-page';
        document.body.setAttribute('tabindex', '0');
        const targetElement = document.createElement('video');
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: `non-fullscreen-container ${ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS}`,
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: `fullscreen-container ${ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS}`,
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            expect(document.body.className).toBe('host-page');
            expect(document.body.getAttribute('tabindex')).toBe('0');

            overlay.setHtml([
                {
                    key: 'subtitle',
                    html: () =>
                        '<span data-asb-subtitle-index="0"><span class="asb-token" data-asb-token-start="0">subtitle</span></span>',
                },
            ]);
            const container = document.querySelector<HTMLElement>('.non-fullscreen-container');
            expect(container?.classList.contains(ASB_TOKEN_CONTAINER_CLASS)).toBe(false);
            expect(container?.hasAttribute('tabindex')).toBe(false);
            expect(selectTokenInRoot(document.body, { subtitleIndex: 0, tokenStart: 0 })).toBe(true);
            expect(container?.classList.contains(ASB_TOKEN_CONTAINER_CLASS)).toBe(true);
            expect(container?.getAttribute('tabindex')).toBe('-1');
            expect(document.activeElement).toBe(container);

            fullscreenElement = document.documentElement;
            document.dispatchEvent(new Event('fullscreenchange'));
            const fullscreenContainer = document.querySelector<HTMLElement>('.fullscreen-container');
            expect(selectTokenInRoot(document.body, { subtitleIndex: 0, tokenStart: 0 })).toBe(true);
            expect(fullscreenContainer?.classList.contains(ASB_TOKEN_CONTAINER_CLASS)).toBe(true);
            expect(fullscreenContainer?.getAttribute('tabindex')).toBe('-1');
            expect(document.activeElement).toBe(fullscreenContainer);
        } finally {
            overlay.dispose();
        }
    });

    it('does not make the document body focusable for tokens outside a subtitle container', () => {
        document.body.className = 'host-page';
        document.body.setAttribute('tabindex', '0');
        document.body.innerHTML =
            '<span data-asb-subtitle-index="0"><span class="asb-token" data-asb-token-start="0">subtitle</span></span>';

        expect(selectTokenInRoot(document.body, { subtitleIndex: 0, tokenStart: 0 })).toBe(true);
        expect(document.body.className).toBe('host-page');
        expect(document.body.getAttribute('tabindex')).toBe('0');
        expect(document.body.classList.contains(ASB_TOKEN_CONTAINER_CLASS)).toBe(false);
    });

    it('updates the class of every subtitle when moving into and out of fullscreen', () => {
        const targetElement = document.createElement('video');
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        overlay.setHtml([
            { key: 'one', html: () => '<span>one</span>' },
            { key: 'two', html: () => '<span>two</span>' },
        ]);
        const nonFullscreenElements = [...document.querySelectorAll('.non-fullscreen-container > div')];
        expect(nonFullscreenElements).toHaveLength(2);
        expect(nonFullscreenElements.every((element) => element.className === 'non-fullscreen-content')).toBe(true);

        fullscreenElement = document.documentElement;
        document.dispatchEvent(new Event('fullscreenchange'));

        const fullscreenElements = [...document.querySelectorAll('.fullscreen-container > div')];
        expect(fullscreenElements).toHaveLength(2);
        expect(fullscreenElements.every((element) => element.className === 'fullscreen-content')).toBe(true);

        fullscreenElement = null;
        document.dispatchEvent(new Event('fullscreenchange'));

        const returnedElements = [...document.querySelectorAll('.non-fullscreen-container > div')];
        expect(returnedElements).toHaveLength(2);
        expect(returnedElements.every((element) => element.className === 'non-fullscreen-content')).toBe(true);

        overlay.dispose();
    });

    it('does not apply subtitle content classes to structural line breaks during transitions', () => {
        const targetElement = document.createElement('video');
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);
        overlay.appendHtml('<span>offset</span>');

        const lineBreak = document.querySelector('.non-fullscreen-container > br');
        expect(lineBreak?.className).toBe('');

        fullscreenElement = document.documentElement;
        document.dispatchEvent(new Event('fullscreenchange'));

        expect(document.querySelector('.fullscreen-container > br')).toBe(lineBreak);
        expect(lineBreak?.className).toBe('');
        expect(
            [...document.querySelectorAll('.fullscreen-container > div')].every(
                (element) => element.className === 'fullscreen-content'
            )
        ).toBe(true);

        fullscreenElement = null;
        document.dispatchEvent(new Event('fullscreenchange'));

        expect(document.querySelector('.non-fullscreen-container > br')).toBe(lineBreak);
        expect(lineBreak?.className).toBe('');

        overlay.dispose();
    });

    it('positions the destination immediately in its fullscreen parent coordinate space', () => {
        const fullscreenRoot = document.createElement('div');
        const videoParent = document.createElement('div');
        const targetElement = document.createElement('video');
        fullscreenRoot.appendChild(videoParent);
        videoParent.appendChild(targetElement);
        document.body.appendChild(fullscreenRoot);

        videoParent.getBoundingClientRect = () => ({ left: 100, top: 50, width: 800, height: 500 }) as DOMRect;
        targetElement.getBoundingClientRect = () => ({ left: 140, top: 90, width: 600, height: 300 }) as DOMRect;
        Object.defineProperty(document, 'elementFromPoint', {
            configurable: true,
            value: () => videoParent.lastElementChild,
        });

        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

        fullscreenElement = fullscreenRoot;
        document.dispatchEvent(new Event('fullscreenchange'));

        const fullscreenContainer = videoParent.querySelector<HTMLElement>('.fullscreen-container');
        expect(fullscreenContainer?.style.left).toBe('340px');
        expect(fullscreenContainer?.style.top).toBe('265px');

        overlay.dispose();
    });

    it('selects a fullscreen player parent when the overlay container ignores pointer events', () => {
        const fullscreenRoot = document.createElement('div');
        const videoParent = document.createElement('div');
        const targetElement = document.createElement('video');
        fullscreenRoot.appendChild(videoParent);
        videoParent.appendChild(targetElement);
        document.body.appendChild(fullscreenRoot);
        videoParent.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500 }) as DOMRect;
        Object.defineProperty(document, 'elementFromPoint', {
            configurable: true,
            value: () => {
                const probe = videoParent.lastElementChild as HTMLElement;
                return probe.style.pointerEvents === 'none' ? targetElement : probe;
            },
        });

        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

        fullscreenElement = fullscreenRoot;
        document.dispatchEvent(new Event('fullscreenchange'));

        expect(videoParent.querySelector('.fullscreen-container')).not.toBeNull();
        overlay.dispose();
    });

    it('accounts for horizontal and vertical document scrolling outside fullscreen', () => {
        const originalScrollX = Object.getOwnPropertyDescriptor(window, 'scrollX');
        const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
        Object.defineProperty(window, 'scrollX', { configurable: true, value: 30 });
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 100 });
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () => ({ left: 10, top: 20, width: 400, height: 200 }) as DOMRect;
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

            const container = document.querySelector<HTMLElement>('.non-fullscreen-container');
            expect(container?.style.left).toBe('240px');
            expect(container?.style.top).toBe('245px');
        } finally {
            overlay.dispose();
            if (originalScrollX) Object.defineProperty(window, 'scrollX', originalScrollX);
            else delete (window as unknown as { scrollX?: number }).scrollX;
            if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY);
            else delete (window as unknown as { scrollY?: number }).scrollY;
        }
    });

    it('anchors bottom subtitles to the video bottom when it is partially clipped', () => {
        const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 500 });
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () => ({ left: 10, top: -100, width: 400, height: 360 }) as DOMRect;
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

            expect(document.querySelector<HTMLElement>('.non-fullscreen-container')?.style.top).toBe('685px');
        } finally {
            overlay.dispose();
            if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY);
            else delete (window as unknown as { scrollY?: number }).scrollY;
        }
    });

    it('keeps top and bottom overlays inside the viewport when the video covers it', () => {
        const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () => ({ left: 0, top: -100, width: 1000, height: 800 }) as DOMRect;
        const topOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'top-container',
            nonFullscreenContentClassName: 'top-content',
            fullscreenContainerClassName: 'fullscreen-top-container',
            fullscreenContentClassName: 'fullscreen-top-content',
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        const bottomOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'bottom-container',
            nonFullscreenContentClassName: 'bottom-content',
            fullscreenContainerClassName: 'fullscreen-bottom-container',
            fullscreenContentClassName: 'fullscreen-bottom-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            topOverlay.setHtml([{ key: 'top', html: () => '<span>top</span>' }]);
            bottomOverlay.setHtml([{ key: 'bottom', html: () => '<span>bottom</span>' }]);

            expect(document.querySelector<HTMLElement>('.top-container')?.style.top).toBe('8px');
            expect(document.querySelector<HTMLElement>('.bottom-container')?.style.top).toBe('525px');
            expect(topOverlay.anchorRect()).toEqual({ left: 0, top: 0, right: 1000, bottom: 600 });
            expect(bottomOverlay.anchorRect()).toEqual({ left: 0, top: 0, right: 1000, bottom: 600 });
        } finally {
            topOverlay.dispose();
            bottomOverlay.dispose();
            if (originalInnerHeight) Object.defineProperty(window, 'innerHeight', originalInnerHeight);
            else delete (window as unknown as { innerHeight?: number }).innerHeight;
        }
    });

    it('does not pin overlays to the viewport when the video is completely outside it', () => {
        const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () => ({ left: 0, top: 700, width: 1000, height: 200 }) as DOMRect;
        const topOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'top-container',
            nonFullscreenContentClassName: 'top-content',
            fullscreenContainerClassName: 'fullscreen-top-container',
            fullscreenContentClassName: 'fullscreen-top-content',
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        const bottomOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'bottom-container',
            nonFullscreenContentClassName: 'bottom-content',
            fullscreenContainerClassName: 'fullscreen-bottom-container',
            fullscreenContentClassName: 'fullscreen-bottom-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            topOverlay.setHtml([{ key: 'top', html: () => '<span>top</span>' }]);
            bottomOverlay.setHtml([{ key: 'bottom', html: () => '<span>bottom</span>' }]);

            expect(document.querySelector<HTMLElement>('.top-container')?.style.top).toBe('708px');
            expect(document.querySelector<HTMLElement>('.bottom-container')?.style.top).toBe('825px');
            expect(topOverlay.anchorRect()).toEqual({ left: 0, top: 700, right: 1000, bottom: 900 });
            expect(bottomOverlay.anchorRect()).toEqual({ left: 0, top: 700, right: 1000, bottom: 900 });
        } finally {
            topOverlay.dispose();
            bottomOverlay.dispose();
            if (originalInnerHeight) Object.defineProperty(window, 'innerHeight', originalInnerHeight);
            else delete (window as unknown as { innerHeight?: number }).innerHeight;
        }
    });

    it('keeps top and bottom overlays attached to the video while it scrolls above the viewport', () => {
        const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
        let scrollY = 0;
        Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () =>
            ({ left: 10, top: 100 - scrollY, width: 400, height: 200 }) as DOMRect;
        const topOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'top-container',
            nonFullscreenContentClassName: 'top-content',
            fullscreenContainerClassName: 'fullscreen-top-container',
            fullscreenContentClassName: 'fullscreen-top-content',
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        const bottomOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'bottom-container',
            nonFullscreenContentClassName: 'bottom-content',
            fullscreenContainerClassName: 'fullscreen-bottom-container',
            fullscreenContentClassName: 'fullscreen-bottom-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            topOverlay.setHtml([{ key: 'top', html: () => '<span>top</span>' }]);
            bottomOverlay.setHtml([{ key: 'bottom', html: () => '<span>bottom</span>' }]);
            const topContainer = document.querySelector<HTMLElement>('.top-container');
            const bottomContainer = document.querySelector<HTMLElement>('.bottom-container');
            expect(topContainer?.style.top).toBe('108px');
            expect(bottomContainer?.style.top).toBe('225px');

            scrollY = 400;
            topOverlay.refresh();
            bottomOverlay.refresh();

            expect(topContainer?.style.top).toBe('108px');
            expect(bottomContainer?.style.top).toBe('225px');
        } finally {
            topOverlay.dispose();
            bottomOverlay.dispose();
            if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY);
            else delete (window as unknown as { scrollY?: number }).scrollY;
        }
    });

    it('preserves the last valid layout while video geometry is transiently unavailable', () => {
        const targetElement = document.createElement('video');
        let rect = { left: 10, top: 20, width: 400, height: 200 };
        targetElement.getBoundingClientRect = () => rect as DOMRect;
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);
        const container = document.querySelector<HTMLElement>('.non-fullscreen-container');
        expect(container?.style.left).toBe('210px');
        expect(container?.style.top).toBe('145px');

        rect = { left: 0, top: 0, width: 0, height: 0 };
        overlay.refresh();

        expect(container?.style.left).toBe('210px');
        expect(container?.style.top).toBe('145px');
        overlay.dispose();
    });

    it('hides an overlay until valid video geometry is available', () => {
        const targetElement = document.createElement('video');
        let rect = { left: 0, top: 0, width: 0, height: 0 };
        targetElement.getBoundingClientRect = () => rect as DOMRect;
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);
        const container = document.querySelector<HTMLElement>('.non-fullscreen-container');
        expect(container?.style.getPropertyValue('visibility')).toBe('hidden');
        expect(container?.style.getPropertyPriority('visibility')).toBe('important');
        expect(overlay.anchorRect()).toBeUndefined();

        rect = { left: 10, top: 20, width: 400, height: 200 };
        overlay.refresh();

        expect(container?.style.visibility).toBe('');
        expect(container?.style.left).toBe('210px');
        expect(container?.style.top).toBe('145px');
        overlay.dispose();
    });

    it('positions windowed subtitles in their actual containing block coordinate space', () => {
        const originalOffsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
        const originalBodyRect = document.body.getBoundingClientRect;
        const originalBodyProperties = Object.fromEntries(
            ['scrollLeft', 'scrollTop', 'clientLeft', 'clientTop'].map((property) => [
                property,
                Object.getOwnPropertyDescriptor(document.body, property),
            ])
        );
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get() {
                return this.classList.contains('non-fullscreen-container') ? document.body : null;
            },
        });
        document.body.getBoundingClientRect = () => ({ left: 20, top: 40, width: 800, height: 600 }) as DOMRect;
        Object.defineProperties(document.body, {
            scrollLeft: { configurable: true, value: 5 },
            scrollTop: { configurable: true, value: 7 },
            clientLeft: { configurable: true, value: 2 },
            clientTop: { configurable: true, value: 3 },
        });
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () => ({ left: 100, top: 100, width: 200, height: 100 }) as DOMRect;
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

            const container = document.querySelector<HTMLElement>('.non-fullscreen-container');
            expect(container?.style.left).toBe('183px');
            expect(container?.style.top).toBe('89px');
        } finally {
            overlay.dispose();
            document.body.getBoundingClientRect = originalBodyRect;
            if (originalOffsetParent) {
                Object.defineProperty(HTMLElement.prototype, 'offsetParent', originalOffsetParent);
            } else {
                delete (HTMLElement.prototype as unknown as { offsetParent?: Element | null }).offsetParent;
            }
            for (const [property, descriptor] of Object.entries(originalBodyProperties)) {
                if (descriptor) Object.defineProperty(document.body, property, descriptor);
                else delete (document.body as unknown as Record<string, unknown>)[property];
            }
        }
    });

    it('reparents the fullscreen container when the video moves to a new player subtree', () => {
        const fullscreenRoot = document.createElement('div');
        const firstParent = document.createElement('div');
        const secondParent = document.createElement('div');
        const targetElement = document.createElement('video');
        fullscreenRoot.append(firstParent, secondParent);
        firstParent.appendChild(targetElement);
        document.body.appendChild(fullscreenRoot);
        firstParent.getBoundingClientRect = secondParent.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 800, height: 500 }) as DOMRect;
        targetElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500 }) as DOMRect;
        Object.defineProperty(document, 'elementFromPoint', {
            configurable: true,
            value: () => targetElement.parentElement?.lastElementChild ?? null,
        });

        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

        fullscreenElement = fullscreenRoot;
        document.dispatchEvent(new Event('fullscreenchange'));
        expect(firstParent.querySelector('.fullscreen-container')).not.toBeNull();

        secondParent.appendChild(targetElement);
        document.dispatchEvent(new Event('fullscreenchange'));

        expect(firstParent.querySelector('.fullscreen-container')).toBeNull();
        expect(secondParent.querySelector('.fullscreen-container')).not.toBeNull();

        overlay.dispose();
    });

    it('attaches the overlay to the active fullscreen player when hit testing cannot find a parent', () => {
        const fullscreenRoot = document.createElement('div');
        const videoParent = document.createElement('div');
        const targetElement = document.createElement('video');
        fullscreenRoot.appendChild(videoParent);
        videoParent.appendChild(targetElement);
        document.body.appendChild(fullscreenRoot);
        targetElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500 }) as DOMRect;
        Object.defineProperty(document, 'elementFromPoint', {
            configurable: true,
            value: () => null,
        });

        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

        fullscreenElement = fullscreenRoot;
        document.dispatchEvent(new Event('fullscreenchange'));

        expect(fullscreenRoot.querySelector('.fullscreen-container')).not.toBeNull();
        expect([...document.body.children].some((element) => element.classList.contains('fullscreen-container'))).toBe(
            false
        );

        overlay.dispose();
    });

    it('keeps document.body as the fallback when it is inside the fullscreen element', () => {
        const videoParent = document.createElement('div');
        const targetElement = document.createElement('video');
        videoParent.appendChild(targetElement);
        document.body.appendChild(videoParent);

        targetElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500 }) as DOMRect;

        Object.defineProperty(document, 'elementFromPoint', {
            configurable: true,
            value: () => null,
        });

        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        overlay.setHtml([{ key: 'subtitle', html: () => '<span>subtitle</span>' }]);

        fullscreenElement = document.documentElement;
        document.dispatchEvent(new Event('fullscreenchange'));

        expect(document.querySelector('.fullscreen-container')?.parentElement).toBe(document.body);

        overlay.dispose();
    });

    it('resizes responsive cached content when the video width changes', () => {
        const targetElement = document.createElement('video');
        Object.defineProperties(targetElement, {
            videoWidth: { value: 1920 },
            videoHeight: { value: 1080 },
        });
        let videoWidth = 640;
        targetElement.getBoundingClientRect = () => ({ left: 0, top: 0, width: videoWidth, height: 360 }) as DOMRect;
        const overlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'non-fullscreen-container',
            nonFullscreenContentClassName: 'non-fullscreen-content',
            fullscreenContainerClassName: 'fullscreen-container',
            fullscreenContentClassName: 'fullscreen-content',
            offsetAnchor: OffsetAnchor.bottom,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        overlay.setHtml([
            {
                key: 'image',
                html: () => '<div class="image" style="width:calc(var(--asb-video-width) * 0.5)"></div>',
            },
        ]);
        const content = document.querySelector<HTMLElement>('.image')!;
        const container = overlay.containerElement!;
        expect(container.style.getPropertyValue('--asb-video-width')).toBe('640px');
        videoWidth = 1280;
        overlay.refresh();
        expect(container.style.getPropertyValue('--asb-video-width')).toBe('1280px');
        expect(document.querySelector('.image')).toBe(content);
        overlay.dispose();
    });
});

describe('CachingElementOverlay element anchor geometry', () => {
    it('reports element bounds matching top/bottom placement and horizontal offset', () => {
        const targetElement = document.createElement('video');
        targetElement.getBoundingClientRect = () => ({ left: 10, top: 20, width: 400, height: 200 }) as DOMRect;
        const topOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'top-container',
            nonFullscreenContentClassName: 'top-content',
            fullscreenContainerClassName: 'fullscreen-top-container',
            fullscreenContentClassName: 'fullscreen-top-content',
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            contentHorizontalOffset: 5,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        const bottomOverlay = new CachingElementOverlay({
            targetElement,
            nonFullscreenContainerClassName: 'bottom-container',
            nonFullscreenContentClassName: 'bottom-content',
            fullscreenContainerClassName: 'fullscreen-bottom-container',
            fullscreenContentClassName: 'fullscreen-bottom-content',
            offsetAnchor: OffsetAnchor.bottom,
            contentPositionOffset: 12,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            topOverlay.setHtml([{ key: 'top', html: () => '<span>top</span>' }]);
            bottomOverlay.setHtml([{ key: 'bottom', html: () => '<span>bottom</span>' }]);

            expect(topOverlay.anchorRect()).toEqual({ left: 10, top: 20, right: 410, bottom: 220 });
            expect(bottomOverlay.anchorRect()).toEqual({ left: 10, top: 20, right: 410, bottom: 220 });
            expect(document.querySelector<HTMLElement>('.top-container')?.style.left).toBe('215px');
            expect(document.querySelector<HTMLElement>('.top-container')?.style.top).toBe('28px');
            expect(document.querySelector<HTMLElement>('.bottom-container')?.style.left).toBe('210px');
            expect(document.querySelector<HTMLElement>('.bottom-container')?.style.top).toBe('208px');
        } finally {
            topOverlay.dispose();
            bottomOverlay.dispose();
        }
    });
});

describe('CachingElementOverlay viewport anchors', () => {
    const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

    beforeEach(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
    });

    afterEach(() => {
        document.body.replaceChildren();
        if (originalInnerWidth) Object.defineProperty(window, 'innerWidth', originalInnerWidth);
        else delete (window as unknown as { innerWidth?: number }).innerWidth;
        if (originalInnerHeight) Object.defineProperty(window, 'innerHeight', originalInnerHeight);
        else delete (window as unknown as { innerHeight?: number }).innerHeight;
    });

    it('positions viewport overlays via top or bottom with horizontal offset and width units', () => {
        const topOverlay = new CachingElementOverlay({
            targetElement: document.body,
            nonFullscreenContainerClassName: 'viewport-top-container',
            nonFullscreenContentClassName: 'viewport-top-content',
            fullscreenContainerClassName: 'viewport-top-container',
            fullscreenContentClassName: 'viewport-top-content',
            anchorMode: 'viewport',
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            contentHorizontalOffset: 12,
            contentWidth: 100,
            contentWidthUnit: '%',
            onMouseOver: () => {},
            onMouseOut: () => {},
        });
        const bottomOverlay = new CachingElementOverlay({
            targetElement: document.body,
            nonFullscreenContainerClassName: 'viewport-bottom-container',
            nonFullscreenContentClassName: 'viewport-bottom-content',
            fullscreenContainerClassName: 'viewport-bottom-container',
            fullscreenContentClassName: 'viewport-bottom-content',
            anchorMode: 'viewport',
            offsetAnchor: OffsetAnchor.bottom,
            contentPositionOffset: 12,
            contentHorizontalOffset: -5,
            contentWidth: 300,
            contentWidthUnit: 'px',
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

        try {
            topOverlay.setHtml([{ key: 'top', html: () => '<span>top</span>' }]);
            bottomOverlay.setHtml([{ key: 'bottom', html: () => '<span>bottom</span>' }]);
            const topContainer = document.querySelector<HTMLElement>('.viewport-top-container')!;
            const bottomContainer = document.querySelector<HTMLElement>('.viewport-bottom-container')!;

            expect(topOverlay.anchorRect()).toEqual({ left: 0, top: 0, right: 800, bottom: 600 });
            expect(bottomOverlay.anchorRect()).toEqual({ left: 0, top: 0, right: 800, bottom: 600 });
            expect(topContainer.style.left).toBe('calc(50% + 12px)');
            expect(topContainer.style.top).toBe('8px');
            expect(topContainer.style.bottom).toBe('');
            expect(topContainer.style.width).toBe('100%');
            expect(bottomContainer.style.left).toBe('calc(50% - 5px)');
            expect(bottomContainer.style.top).toBe('');
            expect(bottomContainer.style.bottom).toBe('12px');
            expect(bottomContainer.style.width).toBe('300px');

            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 250 });
            bottomOverlay.refresh();
            expect(bottomContainer.style.width).toBe('250px');
        } finally {
            topOverlay.dispose();
            bottomOverlay.dispose();
        }
    });
});

describe('CachingElementOverlay document focus', () => {
    let overlay: CachingElementOverlay | undefined;
    let stylesheet: HTMLStyleElement;
    let documentFocused: boolean;
    let fullscreenElement: Element | null;

    beforeEach(() => {
        documentFocused = true;
        fullscreenElement = null;
        // jsdom cannot focus the viewport. Supply that browser state at its public boundary.
        vi.spyOn(document, 'hasFocus').mockImplementation(() => documentFocused);
        Object.defineProperty(document, 'fullscreenElement', {
            configurable: true,
            get: () => fullscreenElement,
        });
        stylesheet = document.createElement('style');
        stylesheet.textContent = readFileSync(join(__dirname, '../entrypoints/video.content/video.css'), 'utf8');
        document.head.appendChild(stylesheet);
    });

    afterEach(() => {
        overlay?.dispose();
        overlay = undefined;
        stylesheet.remove();
        document.body.replaceChildren();
        document.getSelection()?.removeAllRanges();
        delete (document as unknown as { fullscreenElement?: Element | null }).fullscreenElement;
        vi.restoreAllMocks();
    });

    it.each([
        ['top', OffsetAnchor.top],
        ['bottom', OffsetAnchor.bottom],
    ] as const)(
        'highlights selected %s tokens with viewport focus and follows document focus changes',
        (anchor, offsetAnchor) => {
            const bodyAttributes = [...document.body.attributes].map(({ name, value }) => [name, value]);
            const targetElement = document.createElement('video');
            document.body.appendChild(targetElement);
            overlay = new CachingElementOverlay({
                targetElement,
                nonFullscreenContainerClassName: `asb-subtitles-container-${anchor}`,
                fullscreenContainerClassName: `asb-subtitles-container-${anchor}`,
                nonFullscreenContentClassName: 'asbplayer-subtitles',
                fullscreenContentClassName: 'asbplayer-fullscreen-subtitles',
                offsetAnchor,
                onMouseOver: () => {},
                onMouseOut: () => {},
            });
            const render = () => {
                overlay!.setHtml([
                    {
                        key: 'subtitle',
                        html: () =>
                            '<span data-asb-subtitle-index="0"><span class="asb-token" data-asb-token-start="0">word</span></span>',
                    },
                ]);
                expect(
                    selectTokenInRoot(
                        overlay!.containerElement!,
                        { subtitleIndex: 0, tokenStart: 0 },
                        {
                            focusContainer: false,
                            scrollIntoView: false,
                        }
                    )
                ).toBe(true);
            };
            const background = () =>
                getComputedStyle(document.querySelector<HTMLElement>('.asb-token-selected')!).backgroundColor;
            const blue = 'rgb(0, 123, 255)';

            render();
            expect(document.activeElement).toBe(document.body);
            expect(background()).toBe(blue);

            documentFocused = false;
            window.dispatchEvent(new FocusEvent('blur'));
            expect(background()).not.toBe(blue);
            documentFocused = true;
            window.dispatchEvent(new FocusEvent('focus'));
            expect(background()).toBe(blue);

            fullscreenElement = document.documentElement;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect(background()).toBe(blue);
            documentFocused = false;
            window.dispatchEvent(new FocusEvent('blur'));
            expect(background()).not.toBe(blue);
            documentFocused = true;
            window.dispatchEvent(new FocusEvent('focus'));
            expect(background()).toBe(blue);

            fullscreenElement = null;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect(background()).toBe(blue);

            overlay.hide();
            documentFocused = false;
            render();
            expect(background()).not.toBe(blue);
            documentFocused = true;
            window.dispatchEvent(new FocusEvent('focus'));
            expect(background()).toBe(blue);
            expect([...document.body.attributes].map(({ name, value }) => [name, value])).toEqual(bodyAttributes);
        }
    );
});
