export type OverlayEdge = 'top' | 'bottom';

export type OverlayRect = {
    left: number;
    top: number;
    right: number;
    bottom: number;
};

export type OverlaySize = {
    width: number;
    height: number;
};

export type OverlayPlacement = {
    edge: OverlayEdge;
    offset: number;
    crossAxisOffset: number;
};

export type OverlayRegistration = {
    readonly priority: number;
    getAnchorRect: () => OverlayRect | undefined;
    getEdge: () => OverlayEdge;
    getSize: () => OverlaySize | undefined;
    isVisible: () => boolean;
    onPlacement: (placement: OverlayPlacement) => void;
    onDispose?: () => void;
};

export type OverlayRegistrationHandle = {
    requestPlacement: () => void;
    setManual: (placement: OverlayPlacement) => void;
    clearManual: () => void;
    dispose: () => void;
};

export type OverlayObstacleHandle = {
    dispose: () => void;
};

// Lower values are placed first and take priority over higher values.
export const OVERLAY_PRIORITY = {
    mobile: 0,
    statistics: 1,
    notification: 2,
} as const;

export const OVERLAY_NATURAL_OFFSET = 8;
const OVERLAY_OBSTACLE_GAP = 8;

type RegistrationStatus = 'auto-unplaced' | 'auto-placed' | 'pending-unplaced' | 'pending-placed' | 'manual';

type RegistrationState = {
    readonly registration: OverlayRegistration;
    readonly order: number;
    placement: OverlayPlacement;
    status: RegistrationStatus;
    disposed: boolean;
};

const isPendingStatus = (status: RegistrationStatus): boolean =>
    status === 'pending-unplaced' || status === 'pending-placed';

const hasPlacementStatus = (status: RegistrationStatus): boolean =>
    status === 'manual' || status === 'auto-placed' || status === 'pending-placed';

const autoStatus = (status: RegistrationStatus): RegistrationStatus =>
    hasPlacementStatus(status) ? 'auto-placed' : 'auto-unplaced';

function invariant(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(`OverlayLayoutCoordinator invariant violated: ${message}`);
}

type ObstacleState = {
    readonly getRect: () => OverlayRect | undefined;
    disposed: boolean;
};

const NOOP_REGISTRATION_HANDLE: OverlayRegistrationHandle = {
    requestPlacement: () => {},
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
    const left = (anchor.left + anchor.right) / 2 + placement.crossAxisOffset - size.width / 2;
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
    a.edge === b.edge && a.offset === b.offset && a.crossAxisOffset === b.crossAxisOffset;

export class OverlayLayoutCoordinator {
    private _disposed = false;
    private _scheduled = false;
    private _order = 0;
    private readonly _registrations: RegistrationState[] = [];
    private readonly _obstacles: ObstacleState[] = [];

    register(registration: OverlayRegistration): OverlayRegistrationHandle {
        if (this._disposed) {
            return NOOP_REGISTRATION_HANDLE;
        }

        const state: RegistrationState = {
            registration,
            order: this._order++,
            placement: {
                edge: registration.getEdge(),
                offset: OVERLAY_NATURAL_OFFSET,
                crossAxisOffset: 0,
            },
            status: 'auto-unplaced',
            disposed: false,
        };
        this._registrations.push(state);

        return {
            requestPlacement: () => this._requestPlacement(state),
            setManual: (placement) => this._setManual(state, placement),
            clearManual: () => this._clearManual(state),
            dispose: () => this._disposeRegistration(state),
        };
    }

    registerObstacle(getRect: () => OverlayRect | undefined): OverlayObstacleHandle {
        if (this._disposed) {
            return NOOP_OBSTACLE_HANDLE;
        }

        const state: ObstacleState = { getRect, disposed: false };
        this._obstacles.push(state);
        return {
            dispose: () => {
                if (state.disposed) return;
                state.disposed = true;
                const index = this._obstacles.indexOf(state);
                if (index !== -1) this._obstacles.splice(index, 1);
            },
        };
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        const registrations = this._registrations.splice(0);
        for (const obstacle of this._obstacles) obstacle.disposed = true;
        this._obstacles.splice(0);

        for (const state of registrations) {
            if (state.disposed) continue;
            state.disposed = true;
            state.registration.onDispose?.();
        }
    }

    private _requestPlacement(state: RegistrationState): void {
        if (this._disposed || state.disposed || state.status === 'manual') return;
        if (state.status === 'auto-unplaced') state.status = 'pending-unplaced';
        else if (state.status === 'auto-placed') state.status = 'pending-placed';
        this._schedule();
    }

    private _setManual(state: RegistrationState, placement: OverlayPlacement): void {
        if (this._disposed || state.disposed) return;
        state.status = 'manual';
        state.placement = { ...placement };
    }

    private _clearManual(state: RegistrationState): void {
        if (this._disposed || state.disposed) return;
        state.status = 'pending-unplaced';
        this._schedule();
    }

    private _disposeRegistration(state: RegistrationState): void {
        if (state.disposed) return;
        state.disposed = true;
        const index = this._registrations.indexOf(state);
        if (index !== -1) this._registrations.splice(index, 1);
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
        const size = usableSize(state.registration.getSize());
        if (!isValidRect(anchor) || size === undefined) return undefined;
        return placementRect(anchor, state.placement, size);
    }

    private _manualObstacles(): OverlayRect[] {
        const bounds: OverlayRect[] = [];
        for (const state of this._registrations) {
            invariant(!state.disposed, 'disposed registration remains in the registry');
            if (state.status !== 'manual') continue;
            const rect = this._boundsFor(state);
            if (rect !== undefined) bounds.push(rect);
        }
        return bounds;
    }

    private _runPass(): void {
        if (this._disposed) return;

        const autoStates = this._registrations.filter((state) => {
            invariant(!state.disposed, 'disposed registration remains in the registry');
            return state.status !== 'manual';
        });
        const eligible: RegistrationState[] = [];
        for (const state of autoStates) {
            const usable = state.registration.isVisible() && this._boundsFor(state) !== undefined;
            if (usable) {
                eligible.push(state);
            } else {
                state.status = autoStatus(state.status);
            }
        }

        eligible.sort((a, b) => a.registration.priority - b.registration.priority || a.order - b.order);

        const pendingAtStart = new Set(eligible.filter((state) => isPendingStatus(state.status)));
        const resolvedThisPass = new Set<RegistrationState>();
        const placedThisPass = new Set<RegistrationState>();
        let fixedObstacles: OverlayRect[] | undefined;
        const getFixedObstacles = (): OverlayRect[] => {
            if (fixedObstacles === undefined) {
                fixedObstacles = [];
                for (const obstacle of this._obstacles) {
                    invariant(!obstacle.disposed, 'disposed obstacle remains in the registry');
                    const rect = obstacle.getRect();
                    if (isValidRect(rect)) fixedObstacles.push(rect);
                }
            }
            return fixedObstacles;
        };

        for (const state of eligible) {
            if (state.disposed) continue;
            const displaced = !pendingAtStart.has(state) && this._displacedByHigherPriority(state, placedThisPass);
            if (!pendingAtStart.has(state) && !displaced) {
                resolvedThisPass.add(state);
                state.status = autoStatus(state.status);
                continue;
            }

            if (!state.registration.isVisible()) {
                state.status = autoStatus(state.status);
                continue;
            }
            const anchor = state.registration.getAnchorRect();
            const size = usableSize(state.registration.getSize());
            if (!isValidRect(anchor) || size === undefined) {
                state.status = autoStatus(state.status);
                continue;
            }
            const edge = state.registration.getEdge();
            const obstacles = [
                ...this._manualObstacles(),
                ...getFixedObstacles(),
                ...this._autoObstaclesFor(state, eligible, pendingAtStart, resolvedThisPass),
            ];

            let offset = OVERLAY_NATURAL_OFFSET;
            for (let i = 0; i <= obstacles.length; i++) {
                const candidate = placementRect(anchor, { edge, offset, crossAxisOffset: 0 }, size);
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
                const maxOffset =
                    edge === 'top' ? window.innerHeight - size.height - anchor.top : anchor.bottom - size.height;
                offset = Math.max(OVERLAY_NATURAL_OFFSET, Math.min(offset, maxOffset));
            }

            const resolved: OverlayPlacement = { edge, offset, crossAxisOffset: 0 };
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
            if (other.disposed || other.registration.priority >= state.registration.priority) continue;
            const otherBounds = this._boundsFor(other);
            if (otherBounds !== undefined && overlaps(bounds, otherBounds)) return true;
        }
        return false;
    }

    private _autoObstaclesFor(
        state: RegistrationState,
        eligible: readonly RegistrationState[],
        pendingAtStart: ReadonlySet<RegistrationState>,
        resolvedThisPass: ReadonlySet<RegistrationState>
    ): OverlayRect[] {
        const bounds: OverlayRect[] = [];
        for (const other of eligible) {
            if (other === state || other.disposed) continue;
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
