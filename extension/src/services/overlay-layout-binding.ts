import type { CachingElementOverlay, ElementOverlayAnchorMode } from '@project/extension/src/services/element-overlay';
import { OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { OVERLAY_NATURAL_OFFSET } from '@project/extension/src/services/overlay-layout-coordinator';
import type {
    OverlayEdge,
    OverlayLayoutCoordinator,
    OverlayPlacement,
    OverlayRegistrationHandle,
    OverlaySize,
} from '@project/extension/src/services/overlay-layout-coordinator';

type Overlay = Pick<
    CachingElementOverlay,
    'offsetAnchor' | 'contentPositionOffset' | 'contentHorizontalOffset' | 'anchorRect' | 'refresh'
> & {
    readonly anchorMode?: ElementOverlayAnchorMode;
    readonly targetElement?: HTMLElement;
};

type Registrar = Pick<OverlayLayoutCoordinator, 'register'>;

type Options = {
    priority: number;
    coordinator?: Registrar;
    onCoordinatorDisposed?: () => void;
    ignoresFixedObstacles?: boolean;
};

const normalizeSize = (size: OverlaySize | undefined): OverlaySize | undefined =>
    size !== undefined &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0
        ? { width: size.width, height: size.height }
        : undefined;

const sizeEquals = (a: OverlaySize | undefined, b: OverlaySize): boolean =>
    a !== undefined && a.width === b.width && a.height === b.height;

export class OverlayLayoutBinding {
    private readonly _overlay: Overlay;
    private readonly _priority: number;
    private readonly _ignoresFixedObstacles: boolean;
    private readonly _onCoordinatorDisposed?: () => void;
    private _coordinator?: Registrar;
    private _handle?: OverlayRegistrationHandle;
    private _anchorResizeObserver?: ResizeObserver;
    private _visible = false;
    private _size?: OverlaySize;
    private _transientSize?: OverlaySize;
    private _manual = false;
    private _placement: OverlayPlacement;
    private _disposed = false;

    constructor(overlay: Overlay, options: Options) {
        this._overlay = overlay;
        this._priority = options.priority;
        this._ignoresFixedObstacles = options.ignoresFixedObstacles === true;
        this._onCoordinatorDisposed = options.onCoordinatorDisposed;
        this._placement = {
            edge: this._edge(),
            offset: overlay.contentPositionOffset,
            horizontalOffset: overlay.contentHorizontalOffset,
        };
        if (overlay.anchorMode === 'element' && overlay.targetElement !== undefined) {
            this._anchorResizeObserver = new ResizeObserver(() => this.reportAnchorChanged());
            this._anchorResizeObserver.observe(overlay.targetElement);
        }
        if (options.coordinator !== undefined) this.setCoordinator(options.coordinator);
    }

    get placement(): OverlayPlacement {
        return { ...this._placement };
    }

    reportVisible(visible: boolean): void {
        if (this._disposed) return;
        if (!visible) this._transientSize = undefined;
        if (this._visible === visible) return;
        this._visible = visible;
        if (visible && this._size !== undefined) this._requestPlacement();
    }

    reportSize(size: OverlaySize | undefined): void {
        if (this._disposed) return;
        const normalized = normalizeSize(size);
        if (normalized === undefined) {
            this._size = undefined;
            return;
        }
        const changed = !sizeEquals(this._size, normalized);
        this._size = normalized;
        if (this._visible && changed) this._requestPlacement();
    }

    reportTransientSize(size: OverlaySize | undefined): void {
        if (this._disposed) return;
        const normalized = normalizeSize(size);
        if (normalized === undefined) {
            this._transientSize = undefined;
            return;
        }
        const changed = !sizeEquals(this._transientSize, normalized);
        this._transientSize = normalized;
        if (this._visible && this._size !== undefined && changed) {
            this._handle?.notifyTransientBoundsChanged();
        }
    }

    reportAnchorChanged(): void {
        if (this._disposed) return;
        const edge = this._edge();
        if (this._placement.edge !== edge) {
            if (this._manual) {
                this._placement = { ...this._placement, edge };
                this._handle?.setManual(this._placement);
            } else {
                this._placement = { edge, offset: OVERLAY_NATURAL_OFFSET, horizontalOffset: 0 };
                this._applyPlacementToOverlay(this._placement);
            }
        }
        if (this._visible && this._size !== undefined) this._requestPlacement();
    }

    setManual(placement: OverlayPlacement): void {
        if (this._disposed) return;
        this._manual = true;
        this._placement = { ...placement };
        this._applyPlacementToOverlay(this._placement);
        this._handle?.setManual(this._placement);
    }

    clearManual(): void {
        if (this._disposed) return;
        this._manual = false;
        if (this._handle === undefined || !this._visible || this._size === undefined) {
            this._placement = {
                edge: this._edge(),
                offset: OVERLAY_NATURAL_OFFSET,
                horizontalOffset: 0,
            };
            this._applyPlacementToOverlay(this._placement);
        }
        this._handle?.clearManual();
    }

    setCoordinator(coordinator: Registrar | undefined): void {
        if (this._disposed || coordinator === this._coordinator) return;
        this._handle?.dispose();
        this._handle = undefined;
        this._coordinator = coordinator;
        if (coordinator === undefined) return;

        this._handle = coordinator.register({
            priority: this._priority,
            ignoresFixedObstacles: this._ignoresFixedObstacles,
            getAnchorRect: () => this._overlay.anchorRect(),
            getEdge: () => this._edge(),
            getSize: () => this._size,
            getTransientSize: () => this._transientSize,
            isVisible: () => this._visible,
            onPlacement: (placement) => {
                if (this._disposed) return;
                this._placement = { ...placement };
                this._applyPlacementToOverlay(this._placement);
            },
            onDispose: () => {
                this._handle = undefined;
                this._coordinator = undefined;
                if (!this._disposed) this._onCoordinatorDisposed?.();
            },
        });

        if (this._manual) {
            this._handle.setManual(this._placement);
        } else if (this._visible && this._size !== undefined) {
            this._handle.requestPlacement();
        }
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this._anchorResizeObserver?.disconnect();
        this._anchorResizeObserver = undefined;
        this._visible = false;
        this._size = undefined;
        this._transientSize = undefined;
        const handle = this._handle;
        this._handle = undefined;
        this._coordinator = undefined;
        handle?.dispose();
    }

    private _edge(): OverlayEdge {
        return this._overlay.offsetAnchor === OffsetAnchor.top ? 'top' : 'bottom';
    }

    private _requestPlacement(): void {
        if (this._manual) return;
        this._handle?.requestPlacement();
    }

    private _applyPlacementToOverlay(placement: OverlayPlacement): void {
        this._overlay.contentPositionOffset = placement.offset;
        this._overlay.contentHorizontalOffset = placement.horizontalOffset;
        this._overlay.refresh();
    }
}
