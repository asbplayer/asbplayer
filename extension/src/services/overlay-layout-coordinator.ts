import type { OverlayRect } from '@project/extension/src/services/element-overlay';

export type { OverlayRect };

export type OverlayEdge = 'top' | 'bottom';

export type OverlaySize = {
    width: number;
    height: number;
};

export type OverlayPlacement = {
    edge: OverlayEdge;
    offset: number;
    horizontalOffset: number;
};

export type OverlayRegistration = {
    readonly priority: number;
    /**
     * Fixed obstacles are page-level rectangles such as subtitles. Overlays tied to their own
     * anchor (for example notifications) can skip fixed obstacles while still avoiding managed
     * overlays.
     */
    readonly ignoresFixedObstacles?: boolean;
    getAnchorRect: () => OverlayRect | undefined;
    getEdge: () => OverlayEdge;
    getSize: () => OverlaySize | undefined;
    getTransientSize?: () => OverlaySize | undefined;
    isVisible: () => boolean;
    onPlacement: (placement: OverlayPlacement) => void;
    onDispose?: () => void;
};

export type OverlayRegistrationHandle = {
    requestPlacement: () => void;
    notifyTransientBoundsChanged: () => void;
    setManual: (placement: OverlayPlacement) => void;
    clearManual: () => void;
    dispose: () => void;
};

export type OverlayObstacleHandle = {
    dispose: () => void;
};

// Lower values are placed first and take priority over higher values. Equal priorities are
// resolved in registration order.
export const OVERLAY_PRIORITY = {
    mobile: 0,
    statistics: 1,
    notification: 2,
} as const;

export const OVERLAY_NATURAL_OFFSET = 8;
const OVERLAY_OBSTACLE_GAP = 8;

// Placement lifecycle for a registration.
type RegistrationStatus =
    | 'auto-unplaced' // Never resolved; stays at natural offset until requestPlacement.
    | 'auto-placed' // Resolved; left alone unless requested, displaced, or invalidated by viewport change.
    | 'pending-unplaced' // Requested before any placement; survives passes with unusable inputs.
    | 'pending-placed' // Requested after placement/displacement; keeps prior placement until resolved.
    | 'bounds-changed' // Transient size changed; owner stays, lower-priority overlays may be displaced.
    | 'manual'; // User-owned; never moved or scheduled, avoided by newly/re-placed auto overlays.

type RegistrationState = {
    readonly registration: OverlayRegistration;
    placement: OverlayPlacement;
    status: RegistrationStatus;
};

const isPendingStatus = (status: RegistrationStatus): boolean =>
    status === 'pending-unplaced' || status === 'pending-placed';

const hasPlacementStatus = (status: RegistrationStatus): boolean =>
    status === 'manual' || status === 'auto-placed' || status === 'pending-placed' || status === 'bounds-changed';

type ObstacleState = {
    readonly getRect: () => OverlayRect | undefined;
};

const NOOP_REGISTRATION_HANDLE: OverlayRegistrationHandle = {
    requestPlacement: () => {},
    notifyTransientBoundsChanged: () => {},
    setManual: () => {},
    clearManual: () => {},
    dispose: () => {},
};

const NOOP_OBSTACLE_HANDLE: OverlayObstacleHandle = {
    dispose: () => {},
};

const isValidRect = (rect: OverlayRect | undefined): rect is OverlayRect =>
    rect !== undefined &&
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.right) &&
    Number.isFinite(rect.bottom) &&
    rect.right > rect.left &&
    rect.bottom > rect.top;

const usableSize = (size: OverlaySize | undefined): OverlaySize | undefined =>
    size !== undefined &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0
        ? size
        : undefined;

const placementRect = (anchor: OverlayRect, placement: OverlayPlacement, size: OverlaySize): OverlayRect => {
    const left = (anchor.left + anchor.right) / 2 + placement.horizontalOffset - size.width / 2;
    const top =
        placement.edge === 'top' ? anchor.top + placement.offset : anchor.bottom - placement.offset - size.height;
    return {
        left,
        top,
        right: left + size.width,
        bottom: top + size.height,
    };
};

const overlaps = (a: OverlayRect, b: OverlayRect): boolean =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const placementEquals = (a: OverlayPlacement, b: OverlayPlacement): boolean =>
    a.edge === b.edge && a.offset === b.offset && a.horizontalOffset === b.horizontalOffset;

// Resolves the first non-overlapping offset along the placement edge. Obstacles matter only
// when the candidate overlaps one, so non-colliding fixed obstacles (for example subtitles on
// the other side of the video) do not affect placement.
const resolveOffset = (
    anchor: OverlayRect,
    edge: OverlayEdge,
    size: OverlaySize,
    obstacles: readonly OverlayRect[]
): number => {
    let offset = OVERLAY_NATURAL_OFFSET;
    for (let i = 0; i <= obstacles.length; i++) {
        const candidate = placementRect(anchor, { edge, offset, horizontalOffset: 0 }, size);
        const colliding = obstacles.filter((obstacle) => overlaps(candidate, obstacle));
        if (colliding.length === 0) break;

        if (edge === 'top') {
            const farthestBottom = Math.max(...colliding.map((obstacle) => obstacle.bottom));
            offset = farthestBottom + OVERLAY_OBSTACLE_GAP - anchor.top;
        } else {
            const farthestTop = Math.min(...colliding.map((obstacle) => obstacle.top));
            offset = anchor.bottom - farthestTop + OVERLAY_OBSTACLE_GAP;
        }
    }

    if (anchor.top < window.innerHeight && anchor.bottom > 0) {
        const maxOffset = edge === 'top' ? window.innerHeight - size.height - anchor.top : anchor.bottom - size.height;
        offset = Math.max(OVERLAY_NATURAL_OFFSET, Math.min(offset, maxOffset));
    }

    return offset;
};

export class OverlayLayoutCoordinator {
    private _disposed = false;
    private _scheduled = false;
    private _viewportFrame?: number;
    private readonly _registrations = new Set<RegistrationState>();
    private readonly _obstacles = new Set<ObstacleState>();

    private readonly _onViewportChange = () => {
        if (this._disposed || this._viewportFrame !== undefined) return;
        if (!this._hasVisiblePlacementWork()) return;
        this._viewportFrame = requestAnimationFrame(() => {
            this._viewportFrame = undefined;
            if (this._disposed) return;
            this._invalidateVisiblePlacements();
        });
    };

    constructor() {
        window.addEventListener('scroll', this._onViewportChange, { capture: true, passive: true });
        window.addEventListener('resize', this._onViewportChange, { passive: true });
        window.visualViewport?.addEventListener('scroll', this._onViewportChange, { passive: true });
        window.visualViewport?.addEventListener('resize', this._onViewportChange, { passive: true });
    }

    register(registration: OverlayRegistration): OverlayRegistrationHandle {
        if (this._disposed) {
            return NOOP_REGISTRATION_HANDLE;
        }

        const state: RegistrationState = {
            registration,
            placement: {
                edge: registration.getEdge(),
                offset: OVERLAY_NATURAL_OFFSET,
                horizontalOffset: 0,
            },
            status: 'auto-unplaced',
        };
        this._registrations.add(state);

        return {
            requestPlacement: () => this._requestPlacement(state),
            notifyTransientBoundsChanged: () => this._notifyTransientBoundsChanged(state),
            setManual: (placement) => this._setManual(state, placement),
            clearManual: () => this._clearManual(state),
            dispose: () => {
                this._registrations.delete(state);
            },
        };
    }

    registerObstacle(getRect: () => OverlayRect | undefined): OverlayObstacleHandle {
        if (this._disposed) {
            return NOOP_OBSTACLE_HANDLE;
        }

        const state: ObstacleState = { getRect };
        this._obstacles.add(state);
        return {
            dispose: () => {
                this._obstacles.delete(state);
            },
        };
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        if (this._viewportFrame !== undefined) {
            cancelAnimationFrame(this._viewportFrame);
            this._viewportFrame = undefined;
        }
        window.removeEventListener('scroll', this._onViewportChange, { capture: true });
        window.removeEventListener('resize', this._onViewportChange);
        window.visualViewport?.removeEventListener('scroll', this._onViewportChange);
        window.visualViewport?.removeEventListener('resize', this._onViewportChange);
        this._obstacles.clear();

        for (const state of [...this._registrations]) {
            if (!this._registrations.delete(state)) continue;
            state.registration.onDispose?.();
        }
    }

    private _hasVisiblePlacementWork(): boolean {
        for (const state of this._registrations) {
            if (!state.registration.isVisible()) continue;
            if (state.status === 'auto-placed' || state.status === 'bounds-changed' || isPendingStatus(state.status)) {
                return true;
            }
        }
        return false;
    }

    // Viewport changes invalidate previously resolved anchor and obstacle rects. Re-solve
    // auto placements while leaving manual placements fixed. Pending placements stay pending
    // when their inputs are still unusable, so an invalid anchor does not erase the request.
    private _invalidateVisiblePlacements(): void {
        let shouldSchedule = false;
        for (const state of this._registrations) {
            if (state.status === 'manual' || !state.registration.isVisible()) continue;
            if (state.status === 'auto-placed' || state.status === 'bounds-changed') {
                state.status = 'pending-placed';
                shouldSchedule = true;
            } else if (isPendingStatus(state.status) && this._boundsFor(state) !== undefined) {
                shouldSchedule = true;
            }
        }
        if (shouldSchedule) this._schedule();
    }

    private _requestPlacement(state: RegistrationState): void {
        if (this._disposed || !this._registrations.has(state) || state.status === 'manual') {
            return;
        }
        if (state.status === 'auto-unplaced') {
            state.status = 'pending-unplaced';
        } else if (state.status === 'auto-placed' || state.status === 'bounds-changed') {
            state.status = 'pending-placed';
        }
        this._schedule();
    }

    /**
     * Transient bounds (such as a tooltip or popover footprint) expand obstacle coverage without
     * moving the owner. Growing bounds can displace lower-priority auto overlays. Shrinking or
     * clearing them does not pull those overlays back.
     */
    private _notifyTransientBoundsChanged(state: RegistrationState): void {
        if (
            this._disposed ||
            !this._registrations.has(state) ||
            state.status === 'manual' ||
            state.status === 'auto-unplaced'
        ) {
            return;
        }
        if (state.status === 'auto-placed') state.status = 'bounds-changed';
        this._schedule();
    }

    // Manual changes do not schedule a pass and leave existing auto placements in place.
    // Overlays placed in a later pass still treat manual overlays as obstacles.
    private _setManual(state: RegistrationState, placement: OverlayPlacement): void {
        if (this._disposed || !this._registrations.has(state)) return;
        state.status = 'manual';
        state.placement = { ...placement };
    }

    private _clearManual(state: RegistrationState): void {
        if (this._disposed || !this._registrations.has(state)) return;
        state.status = 'pending-unplaced';
        this._schedule();
    }

    private _schedule(): void {
        if (this._scheduled || this._disposed) return;
        this._scheduled = true;
        queueMicrotask(() => {
            this._scheduled = false;
            if (!this._disposed) this._runPass();
        });
    }

    private _boundsFor(state: RegistrationState): OverlayRect | undefined {
        if (!state.registration.isVisible()) return undefined;
        const anchor = state.registration.getAnchorRect();
        const baseSize = usableSize(state.registration.getSize());
        if (!isValidRect(anchor) || baseSize === undefined) return undefined;
        const size = usableSize(state.registration.getTransientSize?.()) ?? baseSize;
        return placementRect(anchor, state.placement, size);
    }

    // Manual overlays are obstacles for every overlay that places in this pass, regardless of
    // priority. Their bounds are read only when a pass needs to place an overlay.
    private _manualObstacles(): OverlayRect[] {
        const bounds: OverlayRect[] = [];
        for (const state of this._registrations) {
            if (state.status !== 'manual') continue;
            const rect = this._boundsFor(state);
            if (rect !== undefined) bounds.push(rect);
        }
        return bounds;
    }

    /**
     * Resolves pending and displaced auto overlays. A pass is not a full relayout:
     * - auto-placed overlays stay put unless another auto overlay placed this pass outranks and
     *   overlaps them, or a viewport change made them pending;
     * - manual overlays never move and do not force existing auto overlays to move;
     * - transient bounds only displace lower-priority auto overlays when the expanded footprint
     *   overlaps them, and do not pull them back after shrinking;
     * - fixed obstacles are read lazily and only avoided by overlays that do not set
     *   `ignoresFixedObstacles`; notifications opt out so they stay attached to their anchor;
     * - `onPlacement` fires only when the resolved placement changed, so repeated passes are
     *   idempotent and cannot trigger a placement loop.
     */
    private _runPass(): void {
        if (this._disposed) return;

        const eligible = [...this._registrations]
            .filter((state) => state.status !== 'manual' && this._boundsFor(state) !== undefined)
            .sort((a, b) => a.registration.priority - b.registration.priority);

        const pendingAtStart = new Set(eligible.filter((state) => isPendingStatus(state.status)));
        const resolvedThisPass = new Set<RegistrationState>();
        const placedThisPass = new Set<RegistrationState>();
        // Fixed obstacles are read once per pass, and only when an overlay that self-places does
        // not ignore them.
        let fixedObstacles: OverlayRect[] | undefined;
        const getFixedObstacles = (): OverlayRect[] => {
            if (fixedObstacles === undefined) {
                fixedObstacles = [];
                for (const obstacle of this._obstacles) {
                    const rect = obstacle.getRect();
                    if (isValidRect(rect)) fixedObstacles.push(rect);
                }
            }
            return fixedObstacles;
        };

        for (const state of eligible) {
            if (!this._registrations.has(state)) continue;
            let selfPlace = pendingAtStart.has(state);
            if (!selfPlace && this._displacedByHigherPriority(state, placedThisPass)) {
                state.status = hasPlacementStatus(state.status) ? 'pending-placed' : 'pending-unplaced';
                selfPlace = true;
            }
            if (!selfPlace) {
                resolvedThisPass.add(state);
                if (state.status === 'bounds-changed') {
                    state.status = 'auto-placed';
                    placedThisPass.add(state);
                }
                continue;
            }

            if (!state.registration.isVisible()) continue;
            const anchor = state.registration.getAnchorRect();
            const size = usableSize(state.registration.getSize());
            if (!isValidRect(anchor) || size === undefined) continue;

            const edge = state.registration.getEdge();
            const obstacles = [
                ...this._manualObstacles(),
                ...(state.registration.ignoresFixedObstacles ? [] : getFixedObstacles()),
                ...this._autoObstaclesFor(state, eligible, pendingAtStart, resolvedThisPass),
            ];
            const offset = resolveOffset(anchor, edge, size, obstacles);

            const resolved: OverlayPlacement = { edge, offset, horizontalOffset: 0 };
            const changed = !hasPlacementStatus(state.status) || !placementEquals(state.placement, resolved);
            state.placement = resolved;
            state.status = 'auto-placed';
            resolvedThisPass.add(state);
            placedThisPass.add(state);
            if (changed) state.registration.onPlacement({ ...resolved });
        }
    }

    private _displacedByHigherPriority(state: RegistrationState, placedThisPass: Set<RegistrationState>): boolean {
        if (placedThisPass.size === 0) return false;
        const bounds = this._boundsFor(state);
        if (bounds === undefined) return false;

        for (const other of placedThisPass) {
            if (!this._registrations.has(other) || other.registration.priority >= state.registration.priority) continue;
            const otherBounds = this._boundsFor(other);
            if (otherBounds !== undefined && overlaps(bounds, otherBounds)) return true;
        }
        return false;
    }

    // Higher-priority (lower numeric value) managed overlays and already-resolved equal-priority
    // overlays constrain placement. A pending equal-priority overlay that has not resolved yet is
    // skipped so it does not become an obstacle before it has been placed.
    private _autoObstaclesFor(
        state: RegistrationState,
        eligible: readonly RegistrationState[],
        pendingAtStart: ReadonlySet<RegistrationState>,
        resolvedThisPass: ReadonlySet<RegistrationState>
    ): OverlayRect[] {
        const bounds: OverlayRect[] = [];
        for (const other of eligible) {
            if (other === state || !this._registrations.has(other)) continue;
            const otherPriority = other.registration.priority;
            const priority = state.registration.priority;
            if (otherPriority > priority) continue;
            if (otherPriority === priority && pendingAtStart.has(other) && !resolvedThisPass.has(other)) continue;

            const rect = this._boundsFor(other);
            if (rect !== undefined) bounds.push(rect);
        }
        return bounds;
    }
}
