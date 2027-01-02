import { OffscreenDomCache } from '@project/common';
import { ASB_OVERLAY_DOCUMENT_FOCUSED_CLASS } from '@project/common/annotations/dom-annotations';
import { clearTouchHoverInRoot } from '@project/common/annotations/dom-native-selection';
import type { SubtitlesWidthUnit } from '@project/common/settings';

export enum OffsetAnchor {
    bottom,
    top,
}

export interface KeyedHtml {
    key?: string;
    html: () => string;
    visible?: boolean;
}

export interface OverlayRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export type ElementOverlayAnchorMode = 'element' | 'viewport';

export interface ElementOverlayParams {
    targetElement: HTMLElement;
    nonFullscreenContainerClassName: string;
    nonFullscreenContentClassName: string;
    fullscreenContainerClassName: string;
    fullscreenContentClassName: string;
    offsetAnchor: OffsetAnchor;
    anchorMode?: ElementOverlayAnchorMode;
    contentPositionOffset?: number;
    contentHorizontalOffset?: number;
    // Width of the container: -1 means 'auto' (as wide as the video), undefined means
    // 'leave the width alone'
    contentWidth?: number;
    contentWidthUnit?: SubtitlesWidthUnit;
    onContainerStyles?: (container: HTMLElement) => void;
    onMouseOver: (event: MouseEvent) => void;
    onMouseOut: (event: MouseEvent) => void;
}

export interface ElementOverlay {
    setHtml(htmls: KeyedHtml[]): void;
    appendHtml(html: string): void;
    refresh(): void;
    hide(): void;
    dispose(): void;
    nonFullscreenContainerClassName: string;
    nonFullscreenContentClassName: string;
    fullscreenContainerClassName: string;
    fullscreenContentClassName: string;
    offsetAnchor: OffsetAnchor;
    anchorMode: ElementOverlayAnchorMode;
    readonly targetElement: HTMLElement;
    contentPositionOffset: number;
    contentHorizontalOffset: number;
    contentWidth?: number;
    contentWidthUnit?: SubtitlesWidthUnit;
    anchorRect(): OverlayRect | undefined;
    displayingElements: () => Iterable<HTMLElement>;
    containerElement: HTMLElement | undefined;
}

interface ApplyContainerStylesOptions {
    fullscreen: boolean;
}

interface AnchorLayoutProps {
    readonly offsetAnchor: OffsetAnchor;
    readonly contentPositionOffset: number;
    readonly contentHorizontalOffset: number;
    readonly contentWidth?: number;
    readonly contentWidthUnit: SubtitlesWidthUnit;
}

interface AnchorLayout {
    anchorRect(targetElement: HTMLElement): OverlayRect | undefined;
    applyStyles(
        container: HTMLElement,
        targetElement: HTMLElement,
        overlay: AnchorLayoutProps,
        options: ApplyContainerStylesOptions
    ): void;
}

const elementAnchorLayout: AnchorLayout = {
    anchorRect(targetElement) {
        const rect = targetElement.getBoundingClientRect();
        if (
            !Number.isFinite(rect.left) ||
            !Number.isFinite(rect.top) ||
            !Number.isFinite(rect.width) ||
            !Number.isFinite(rect.height) ||
            rect.width <= 0 ||
            rect.height <= 0
        ) {
            return undefined;
        }

        const videoBottom = rect.top + rect.height;
        const videoIntersectsViewport = rect.top < window.innerHeight && videoBottom > 0;
        const videoCoversViewport = rect.top < 0 && videoBottom > window.innerHeight;
        return {
            left: rect.left,
            top: videoCoversViewport ? 0 : rect.top,
            right: rect.left + rect.width,
            bottom: videoIntersectsViewport ? Math.min(videoBottom, window.innerHeight) : videoBottom,
        };
    },
    applyStyles(container, targetElement, overlay, { fullscreen }) {
        const anchor = this.anchorRect(targetElement);
        if (anchor === undefined) {
            if (container.style.left === '' || container.style.top === '') {
                container.style.setProperty('visibility', 'hidden', 'important');
            }
            return;
        }

        container.style.removeProperty('visibility');

        let left = anchor.left + (anchor.right - anchor.left) / 2 + overlay.contentHorizontalOffset;
        let top =
            overlay.offsetAnchor === OffsetAnchor.bottom
                ? anchor.bottom - overlay.contentPositionOffset
                : anchor.top + overlay.contentPositionOffset;

        const containingBlock =
            container.offsetParent instanceof HTMLElement
                ? container.offsetParent
                : fullscreen
                  ? container.parentElement
                  : null;
        if (containingBlock) {
            const containingBlockRect = containingBlock.getBoundingClientRect();
            left += containingBlock.scrollLeft - containingBlock.clientLeft - containingBlockRect.left;
            top += containingBlock.scrollTop - containingBlock.clientTop - containingBlockRect.top;
        } else {
            left += window.scrollX;
            top += window.scrollY;
        }

        const videoWidth = anchor.right - anchor.left;
        container.style.left = left + 'px';
        container.style.setProperty('--asb-video-width', `${videoWidth}px`);

        if (overlay.contentWidth === -1) {
            container.style.maxWidth = videoWidth + 'px';
            container.style.width = '';
        } else if (overlay.contentWidth !== undefined) {
            container.style.maxWidth = '';
            const width =
                overlay.contentWidthUnit === 'px' ? overlay.contentWidth : (videoWidth * overlay.contentWidth) / 100;
            container.style.width = Math.min(window.innerWidth, width) + 'px';
        }

        container.style.top = top + 'px';
        container.style.bottom = '';
    },
};

const viewportAnchorLayout: AnchorLayout = {
    anchorRect() {
        return {
            left: 0,
            top: 0,
            right: window.innerWidth,
            bottom: window.innerHeight,
        };
    },
    applyStyles(container, _targetElement, overlay) {
        const viewportWidth = window.innerWidth;
        container.style.removeProperty('visibility');
        container.style.left = `calc(50% + ${overlay.contentHorizontalOffset}px)`;
        if (overlay.offsetAnchor === OffsetAnchor.bottom) {
            container.style.top = '';
            container.style.bottom = overlay.contentPositionOffset + 'px';
        } else {
            container.style.top = overlay.contentPositionOffset + 'px';
            container.style.bottom = '';
        }

        if (overlay.contentWidth === -1) {
            container.style.maxWidth = viewportWidth + 'px';
            container.style.width = '';
        } else if (overlay.contentWidth !== undefined) {
            container.style.maxWidth = '';
            container.style.width =
                overlay.contentWidthUnit === 'px'
                    ? Math.min(viewportWidth, overlay.contentWidth) + 'px'
                    : `${overlay.contentWidth}%`;
        }
    },
};

const anchorLayouts: Record<ElementOverlayAnchorMode, AnchorLayout> = {
    element: elementAnchorLayout,
    viewport: viewportAnchorLayout,
};

export class CachingElementOverlay implements ElementOverlay {
    readonly targetElement: HTMLElement;

    private readonly domCache: OffscreenDomCache = new OffscreenDomCache();

    private fullscreenContainerElement?: HTMLElement;
    private defaultContentElement?: HTMLElement;
    private nonFullscreenContainerElement?: HTMLElement;
    private nonFullscreenElementFullscreenChangeListener?: (this: any, event: Event) => any;
    private nonFullscreenStylesInterval?: ReturnType<typeof setInterval>;
    private nonFullscreenElementFullscreenPollingInterval?: ReturnType<typeof setInterval>;
    private fullscreenElementFullscreenChangeListener?: (this: any, event: Event) => any;
    private fullscreenElementFullscreenPollingInterval?: ReturnType<typeof setInterval>;
    private fullscreenStylesInterval?: ReturnType<typeof setInterval>;
    private layoutAnimationFrame?: number;
    private onMouseOver: (event: MouseEvent) => void;
    private onMouseOut: (event: MouseEvent) => void;
    private readonly onContainerStyles?: (container: HTMLElement) => void;
    private documentFocusChangeListener?: () => void;

    nonFullscreenContainerClassName: string;
    nonFullscreenContentClassName: string;
    fullscreenContainerClassName: string;
    fullscreenContentClassName: string;
    offsetAnchor: OffsetAnchor = OffsetAnchor.bottom;
    anchorMode: ElementOverlayAnchorMode = 'element';
    contentPositionOffset: number;
    contentHorizontalOffset: number;
    contentWidth?: number;
    contentWidthUnit: SubtitlesWidthUnit = '%';

    constructor({
        targetElement,
        nonFullscreenContainerClassName,
        nonFullscreenContentClassName,
        fullscreenContainerClassName,
        fullscreenContentClassName,
        offsetAnchor,
        anchorMode,
        contentPositionOffset,
        contentHorizontalOffset,
        contentWidth,
        contentWidthUnit,
        onMouseOver,
        onMouseOut,
        onContainerStyles,
    }: ElementOverlayParams) {
        this.targetElement = targetElement;
        this.nonFullscreenContainerClassName = nonFullscreenContainerClassName;
        this.nonFullscreenContentClassName = nonFullscreenContentClassName;
        this.fullscreenContainerClassName = fullscreenContainerClassName;
        this.fullscreenContentClassName = fullscreenContentClassName;
        this.offsetAnchor = offsetAnchor;
        this.anchorMode = anchorMode ?? 'element';
        this.contentPositionOffset = contentPositionOffset ?? 75;
        this.contentHorizontalOffset = contentHorizontalOffset ?? 0;
        this.contentWidth = contentWidth;
        this.contentWidthUnit = contentWidthUnit ?? '%';
        this.onMouseOver = onMouseOver;
        this.onMouseOut = onMouseOut;
        this.onContainerStyles = onContainerStyles;
    }

    *displayingElements() {
        function* grandChildren(container: HTMLElement) {
            for (const content of container.childNodes) {
                for (const el of content.childNodes) {
                    if (el instanceof HTMLElement) {
                        yield el;
                    }
                }
            }
        }

        const container = this.containerElement;

        if (container !== undefined) {
            for (const el of grandChildren(container)) {
                yield el;
            }
        }
    }

    get containerElement() {
        if (document.fullscreenElement && this.fullscreenContainerElement !== undefined) {
            return this.fullscreenContainerElement;
        } else if (!document.fullscreenElement && this.nonFullscreenContainerElement !== undefined) {
            return this.nonFullscreenContainerElement;
        }

        return undefined;
    }

    uncacheHtml() {
        this.domCache.clear();
    }

    cacheHtml(key: string, html: string) {
        this.domCache.add(key, html);
    }

    cachedHtmlElement(key: string): HTMLElement | undefined {
        return this.domCache.has(key) ? this.domCache.get(key) : undefined;
    }

    hasCachedHtml(key: string) {
        return this.domCache.has(key);
    }

    removeCachedHtml(key: string) {
        this.domCache.delete(key);
    }

    setHtml(htmls: KeyedHtml[]) {
        if (document.fullscreenElement) {
            this._displayFullscreenContentElementsWithHtml(htmls);
        } else {
            this._displayNonFullscreenContentElementsWithHtml(htmls);
        }
    }

    private _displayNonFullscreenContentElementsWithHtml(htmls: KeyedHtml[]) {
        this._displayNonFullscreenContentElements(this._contentElementsWithHtml(htmls));
    }

    private _displayNonFullscreenContentElements(contentElements: HTMLElement[]) {
        for (const contentElement of contentElements) {
            contentElement.className = this.nonFullscreenContentClassName;
        }

        const container = this._nonFullscreenContainerElement();
        this._setChildren(container, contentElements);
    }

    private _displayFullscreenContentElementsWithHtml(htmls: KeyedHtml[]) {
        this._displayFullscreenContentElements(this._contentElementsWithHtml(htmls));
    }

    private _contentElementsWithHtml(htmls: KeyedHtml[]): HTMLElement[] {
        return htmls.map((html) => {
            const element = this._cachedContentElement(html.html, html.key);
            const visible = html.visible !== false;
            element.style.visibility = visible ? '' : 'hidden';
            element.style.pointerEvents = visible ? 'auto' : 'none';
            element.setAttribute('aria-hidden', String(!visible));
            return element;
        });
    }

    private _displayFullscreenContentElements(contentElements: HTMLElement[]) {
        for (const contentElement of contentElements) {
            contentElement.className = this.fullscreenContentClassName;
        }

        const container = this._fullscreenContainerElement();
        this._setChildren(container, contentElements);
    }

    private _nonFullscreenContainerElement() {
        if (this.nonFullscreenContainerElement) {
            return this.nonFullscreenContainerElement;
        }

        const container = document.createElement('div');
        container.className = this.nonFullscreenContainerClassName;
        container.style.setProperty('pointer-events', 'none', 'important');
        container.onmouseover = this.onMouseOver;
        container.onmouseout = this.onMouseOut;
        document.body.appendChild(container);
        this._applyContainerStyles(container, { fullscreen: false });

        const toggle = () => {
            if (document.fullscreenElement) {
                container.style.setProperty('display', 'none', 'important');
                this._transferChildren(container, this._fullscreenContainerElement(), this.fullscreenContentClassName);
                if (this.fullscreenContainerElement) {
                    this._refreshContainerStylesAfterLayout(this.fullscreenContainerElement, { fullscreen: true });
                }
            } else {
                container.style.display = '';

                if (this.fullscreenContainerElement) {
                    this._transferChildren(
                        this.fullscreenContainerElement,
                        container,
                        this.nonFullscreenContentClassName
                    );
                }
                this._refreshContainerStylesAfterLayout(container, { fullscreen: false });
            }
        };

        toggle();
        this.nonFullscreenElementFullscreenChangeListener = () => toggle();
        this.nonFullscreenStylesInterval = setInterval(
            () => this._applyContainerStyles(container, { fullscreen: false }),
            1000
        );
        this.nonFullscreenElementFullscreenPollingInterval = setInterval(() => toggle(), 1000);
        document.addEventListener('fullscreenchange', this.nonFullscreenElementFullscreenChangeListener);
        this.nonFullscreenContainerElement = container;
        return container;
    }

    private _fullscreenContainerElement() {
        if (this.fullscreenContainerElement) {
            return this.fullscreenContainerElement;
        }

        const container = document.createElement('div');
        container.className = this.fullscreenContainerClassName;
        container.style.setProperty('pointer-events', 'none', 'important');
        container.onmouseover = this.onMouseOver;
        container.onmouseout = this.onMouseOut;
        this._findFullscreenParentElement(container).appendChild(container);
        this._applyContainerStyles(container, { fullscreen: true });
        container.style.setProperty('display', 'none', 'important');

        const toggle = () => {
            if (document.fullscreenElement) {
                if (container.style.display === 'none' || this._fullscreenContainerParentIsStale(container)) {
                    container.style.display = '';
                    container.remove();
                    this._findFullscreenParentElement(container).appendChild(container);
                    this._refreshContainerStylesAfterLayout(container, { fullscreen: true });
                }

                if (this.nonFullscreenContainerElement) {
                    this._transferChildren(
                        this.nonFullscreenContainerElement,
                        container,
                        this.fullscreenContentClassName
                    );
                }
            } else if (!document.fullscreenElement) {
                container.style.setProperty('display', 'none', 'important');
                this._transferChildren(
                    container,
                    this._nonFullscreenContainerElement(),
                    this.nonFullscreenContentClassName
                );
                if (this.nonFullscreenContainerElement) {
                    this._refreshContainerStylesAfterLayout(this.nonFullscreenContainerElement, {
                        fullscreen: false,
                    });
                }
            }
        };

        toggle();
        this.fullscreenElementFullscreenChangeListener = () => toggle();
        this.fullscreenStylesInterval = setInterval(
            () => this._applyContainerStyles(container, { fullscreen: true }),
            1000
        );
        this.fullscreenElementFullscreenPollingInterval = setInterval(() => toggle(), 1000);
        document.addEventListener('fullscreenchange', this.fullscreenElementFullscreenChangeListener);
        this.fullscreenContainerElement = container;
        return this.fullscreenContainerElement;
    }

    private _findFullscreenParentElement(container: HTMLElement): HTMLElement {
        const testNode = container.cloneNode(true) as HTMLElement;
        testNode.style.setProperty('pointer-events', 'auto', 'important');
        testNode.innerHTML = '&nbsp;'; // The node needs to take up some space to perform test clicks
        let current = this.targetElement.parentElement;

        if (!current) {
            return document.body;
        }

        const targetElementRootNode = this.targetElement.getRootNode();
        const rootNode: ShadowRoot | Document =
            targetElementRootNode instanceof ShadowRoot ? targetElementRootNode : document;

        let chosen: HTMLElement | undefined = undefined;

        do {
            const rect = current.getBoundingClientRect();

            if (
                rect.height > 0 &&
                (typeof chosen === 'undefined' ||
                    // Typescript is not smart enough to know that it's possible for 'chosen' to be defined here
                    rect.height >= (chosen as HTMLElement).getBoundingClientRect().height) &&
                this._clickable(rootNode, current, testNode)
            ) {
                chosen = current;
                break;
            }

            current = current.parentElement;
        } while (current && !current.isSameNode(document.body.parentElement));

        if (chosen) {
            return chosen;
        }

        const fullscreenElement = document.fullscreenElement;
        if (
            fullscreenElement instanceof HTMLElement &&
            fullscreenElement.contains(this.targetElement) &&
            !fullscreenElement.isSameNode(this.targetElement) &&
            !fullscreenElement.contains(document.body)
        ) {
            return fullscreenElement;
        }

        return document.body;
    }

    private _transferChildren(source: HTMLElement, destination: HTMLElement, contentClassName: string) {
        if (!source || !destination) return;
        if (source === destination) return;

        while (source.firstChild) {
            if (source.firstChild instanceof HTMLDivElement) source.firstChild.className = contentClassName;
            destination.appendChild(source.firstChild);
        }
    }

    private _fullscreenContainerParentIsStale(container: HTMLElement) {
        const parent = container.parentElement;
        return !container.isConnected || parent === null || !parent.contains(this.targetElement);
    }

    private _setChildren(containerElement: HTMLElement, contentElements: HTMLElement[]) {
        const next = new Set(contentElements);
        for (const child of [...containerElement.children]) {
            if (!next.has(child as HTMLElement)) {
                clearTouchHoverInRoot(child);
                this.domCache.return(child as HTMLElement);
            }
        }
        for (const [index, element] of contentElements.entries()) {
            const current = containerElement.children[index];
            if (current !== element) containerElement.insertBefore(element, current ?? null);
        }
    }

    private _cachedContentElement(html: () => string, key: string | undefined) {
        if (key === undefined) {
            if (!this.defaultContentElement) {
                this.defaultContentElement = document.createElement('div');
            }

            this.defaultContentElement.innerHTML = html();
            return this.defaultContentElement;
        }

        return this.domCache.get(key, html);
    }

    appendHtml(html: string) {
        if (document.fullscreenElement) {
            this._appendHtml(`${html}\n`, this.fullscreenContentClassName, this._fullscreenContainerElement());
        } else {
            this._appendHtml(`${html}\n`, this.nonFullscreenContentClassName, this._nonFullscreenContainerElement());
        }
    }

    private _appendHtml(html: string, className: string, container: HTMLElement) {
        const breakLine = document.createElement('br');
        const content = document.createElement('div');
        content.innerHTML = html;
        content.className = className;
        container.appendChild(breakLine);
        container.appendChild(content);
    }

    refresh() {
        if (this.fullscreenContainerElement) {
            this._applyContainerStyles(this.fullscreenContainerElement, { fullscreen: true });
        }

        if (this.nonFullscreenContainerElement) {
            this._applyContainerStyles(this.nonFullscreenContainerElement, { fullscreen: false });
        }
    }

    hide() {
        if (this.documentFocusChangeListener) {
            window.removeEventListener('focus', this.documentFocusChangeListener, true);
            window.removeEventListener('blur', this.documentFocusChangeListener, true);
            this.documentFocusChangeListener = undefined;
        }

        if (this.nonFullscreenElementFullscreenChangeListener) {
            document.removeEventListener('fullscreenchange', this.nonFullscreenElementFullscreenChangeListener);
        }

        if (this.nonFullscreenStylesInterval) {
            clearInterval(this.nonFullscreenStylesInterval);
        }

        if (this.nonFullscreenElementFullscreenPollingInterval) {
            clearInterval(this.nonFullscreenElementFullscreenPollingInterval);
        }

        if (this.fullscreenElementFullscreenChangeListener) {
            document.removeEventListener('fullscreenchange', this.fullscreenElementFullscreenChangeListener);
        }

        if (this.fullscreenStylesInterval) {
            clearInterval(this.fullscreenStylesInterval);
        }

        if (this.fullscreenElementFullscreenPollingInterval) {
            clearInterval(this.fullscreenElementFullscreenPollingInterval);
        }

        if (this.layoutAnimationFrame !== undefined) {
            cancelAnimationFrame(this.layoutAnimationFrame);
            this.layoutAnimationFrame = undefined;
        }

        if (this.defaultContentElement) {
            clearTouchHoverInRoot(this.defaultContentElement);
            this.defaultContentElement.remove();
            this.defaultContentElement = undefined;
        }
        if (this.nonFullscreenContainerElement) {
            clearTouchHoverInRoot(this.nonFullscreenContainerElement);
            this.nonFullscreenContainerElement.remove();
            this.nonFullscreenContainerElement = undefined;
        }
        if (this.fullscreenContainerElement) {
            clearTouchHoverInRoot(this.fullscreenContainerElement);
            this.fullscreenContainerElement.remove();
            this.fullscreenContainerElement = undefined;
        }
    }

    private _refreshContainerStylesAfterLayout(container: HTMLElement, options: ApplyContainerStylesOptions) {
        this._applyContainerStyles(container, options);
        if (this.layoutAnimationFrame !== undefined) cancelAnimationFrame(this.layoutAnimationFrame);
        // Page-owned fullscreenchange listeners may update the player after ours runs.
        // Measure again after the event dispatch using the resulting DOM and styles.
        this.layoutAnimationFrame = requestAnimationFrame(() => {
            this.layoutAnimationFrame = undefined;
            if (container.isConnected) this._applyContainerStyles(container, options);
        });
    }

    anchorRect(): OverlayRect | undefined {
        return anchorLayouts[this.anchorMode].anchorRect(this.targetElement);
    }

    private _applyContainerStyles(container: HTMLElement, options: ApplyContainerStylesOptions) {
        this._trackDocumentFocus(container);
        anchorLayouts[this.anchorMode].applyStyles(container, this.targetElement, this, options);
        this.onContainerStyles?.(container);
    }

    private _trackDocumentFocus(container: HTMLElement) {
        // The page can have focus even when body does not match :focus-within.
        // Track document focus on our overlays without changing body attributes.
        container.classList.toggle(ASB_OVERLAY_DOCUMENT_FOCUSED_CLASS, document.hasFocus());
        if (this.documentFocusChangeListener) return;

        this.documentFocusChangeListener = () => {
            const focused = document.hasFocus();
            this.nonFullscreenContainerElement?.classList.toggle(ASB_OVERLAY_DOCUMENT_FOCUSED_CLASS, focused);
            this.fullscreenContainerElement?.classList.toggle(ASB_OVERLAY_DOCUMENT_FOCUSED_CLASS, focused);
        };
        window.addEventListener('focus', this.documentFocusChangeListener, true);
        window.addEventListener('blur', this.documentFocusChangeListener, true);
    }

    private _clickable(rootNode: Document | ShadowRoot, container: HTMLElement, element: HTMLElement): boolean {
        container.appendChild(element);
        const rect = element.getBoundingClientRect();
        const clickedElement = rootNode.elementFromPoint(rect.x, rect.y);
        const clickable = element.isSameNode(clickedElement) || element.contains(clickedElement);
        element.remove();
        return clickable;
    }

    dispose() {
        this.hide();
        this.domCache.clear();
    }
}
