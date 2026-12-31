import type {
    NotificationStackEntry,
    NotificationStackEvent,
    NotificationStackSeverity,
    NotificationStackUpdateAlert,
} from '@project/common';
import { asbError } from '@project/common/log';

export const defaultNotificationAutoHideDurationMs: Readonly<Record<NotificationStackSeverity, number | null>> = {
    info: 3000,
    success: 3000,
    warning: 5000,
    error: null,
};

export interface NotificationInput {
    readonly key?: string;
    readonly severity?: NotificationStackSeverity;
    readonly text?: string;
    readonly locKey?: string;
    readonly replacements?: Readonly<Record<string, string>>;
    readonly updateAlert?: NotificationStackUpdateAlert;
    /** A number overrides the severity default; `null` is persistent regardless of severity. */
    readonly autoHideDuration?: number | null;
    readonly action?: { readonly label: string; readonly onAction: () => void };
    readonly onDismiss?: () => void;
    readonly onTimeout?: () => void;
    readonly pauseOnHover?: boolean;
    /** Keep this entry when cap eviction removes older auto-dismissible entries. */
    readonly evictionExempt?: boolean;
}

interface Entry {
    readonly key: string;
    readonly severity: NotificationStackSeverity;
    readonly text?: string;
    readonly locKey?: string;
    readonly replacements?: Readonly<Record<string, string>>;
    readonly updateAlert?: NotificationStackUpdateAlert;
    readonly action?: { readonly label: string; readonly onAction: () => void };
    readonly onDismiss?: () => void;
    readonly onTimeout?: () => void;
    readonly pauseOnHover: boolean;
    readonly evictionExempt: boolean;
    readonly autoHideDuration: number | null;
    timer?: ReturnType<typeof setTimeout>;
    hovered: boolean;
}

export interface NotificationStackView {
    setEventHandler(handler: (event: NotificationStackEvent) => void): void;
    setReconnectHandler?(handler: () => void): void;
    update(notifications: readonly NotificationStackEntry[]): void;
    dispose(): void;
}

export interface NotificationStackControllerOptions {
    readonly maxVisible?: number;
}

const DEFAULT_MAX_VISIBLE = 3;
const HOVER_LEAVE_TIMEOUT_MS = 1000;

export class NotificationStackController {
    private entries: Entry[] = [];
    private nextId = 0;
    private disposed = false;
    private readonly maxVisible: number;

    constructor(
        private readonly view: NotificationStackView,
        options: NotificationStackControllerOptions = {}
    ) {
        this.maxVisible = options.maxVisible ?? DEFAULT_MAX_VISIBLE;
        this.view.setEventHandler((event) => this.handleViewEvent(event));
        this.view.setReconnectHandler?.(() => this.resetHover());
    }

    notify(input: NotificationInput): string {
        const key = input.key ?? `notification-${this.nextId++}`;
        if (this.disposed) return key;
        const severity = input.severity ?? 'info';
        const autoHideDuration =
            input.autoHideDuration === undefined
                ? defaultNotificationAutoHideDurationMs[severity]
                : input.autoHideDuration;
        const existingIndex = this.entries.findIndex((candidate) => candidate.key === key);
        const existing = existingIndex >= 0 ? this.entries[existingIndex] : undefined;
        const pauseOnHover = input.pauseOnHover ?? existing?.pauseOnHover ?? false;
        const entry: Entry = {
            key,
            severity,
            text: input.text,
            locKey: input.locKey,
            replacements: input.replacements,
            updateAlert: input.updateAlert,
            action: input.action,
            onDismiss: input.onDismiss,
            onTimeout: input.onTimeout,
            pauseOnHover,
            evictionExempt: input.evictionExempt ?? existing?.evictionExempt ?? false,
            autoHideDuration,
            hovered: existing?.hovered === true && pauseOnHover,
        };

        if (existingIndex >= 0) {
            this.clearTimer(this.entries[existingIndex]);
            this.entries[existingIndex] = entry;
        } else {
            this.entries.unshift(entry);
            while (this.entries.length > this.maxVisible) {
                const evictIndex = this.findEvictIndex(entry);
                if (evictIndex < 0) break;

                const [removed] = this.entries.splice(evictIndex, 1);
                if (removed) this.clearTimer(removed);
            }
        }

        if (entry.autoHideDuration !== null && !entry.hovered) {
            this.scheduleTimer(entry, entry.autoHideDuration);
        }
        this.render();
        return key;
    }

    private findEvictIndex(inserted: Entry): number {
        let persistentFallback = -1;

        // Prefer evicting the oldest auto-dismissible entry that isn't protected by an action
        // or explicit exemption. Only evict a persistent entry when no auto-dismissible candidate exists.
        for (let index = this.entries.length - 1; index >= 0; --index) {
            const candidate = this.entries[index];
            if (candidate === inserted || candidate.action !== undefined || candidate.evictionExempt) {
                continue;
            }
            if (candidate.autoHideDuration !== null) {
                return index;
            }
            if (persistentFallback < 0) {
                persistentFallback = index;
            }
        }

        return persistentFallback;
    }

    private dismiss(key: string): void {
        const entry = this.removeEntry(key);
        if (!entry) return;
        this.render();
        this.invoke(entry.onDismiss, 'dismiss');
    }

    clearEntry(key: string): void {
        if (this.disposed || !this.removeEntry(key)) return;
        this.render();
    }

    refreshView(): void {
        if (this.disposed) return;
        this.render();
    }

    private resetHover(): void {
        if (this.disposed) return;
        for (const entry of this.entries) {
            if (!entry.hovered) continue;
            entry.hovered = false;
            if (entry.autoHideDuration !== null) {
                this.scheduleTimer(entry, entry.autoHideDuration);
            }
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const entry of this.entries) this.clearTimer(entry);
        this.entries = [];
        this.view.dispose();
    }

    private handleViewEvent(event: NotificationStackEvent): void {
        if (this.disposed) return;
        const entry = this.entries.find((candidate) => candidate.key === event.key);
        if (!entry) return;

        switch (event.type) {
            case 'dismiss':
                this.dismiss(event.key);
                break;
            case 'action': {
                const removed = this.removeEntry(event.key);
                if (!removed) return;
                this.render();
                this.invoke(removed.action?.onAction, 'action');
                break;
            }
            case 'hover-enter':
                if (!entry.pauseOnHover) return;
                entry.hovered = true;
                this.clearTimer(entry);
                break;
            case 'hover-leave':
                if (!entry.pauseOnHover || !entry.hovered) return;
                entry.hovered = false;
                this.clearTimer(entry);
                if (entry.autoHideDuration === null) return;
                entry.timer = setTimeout(() => {
                    entry.timer = undefined;
                    this.timeout(entry);
                }, HOVER_LEAVE_TIMEOUT_MS);
                break;
        }
    }

    private render(): void {
        this.view.update(
            this.entries.map((entry) => ({
                key: entry.key,
                severity: entry.severity,
                text: entry.text,
                ...(entry.locKey === undefined ? {} : { locKey: entry.locKey, replacements: entry.replacements }),
                updateAlert: entry.updateAlert,
                action: entry.action ? { label: entry.action.label } : undefined,
            }))
        );
    }

    private scheduleTimer(entry: Entry, delayMs: number): void {
        this.clearTimer(entry);
        entry.timer = setTimeout(() => {
            entry.timer = undefined;
            this.timeout(entry);
        }, delayMs);
    }

    private clearTimer(entry: Entry): void {
        if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
        }
    }

    private timeout(entry: Entry): void {
        if (this.disposed || !this.entries.includes(entry)) return;
        this.removeEntry(entry.key);
        this.render();
        this.invoke(entry.onTimeout, 'timeout');
    }

    private removeEntry(key: string): Entry | undefined {
        const index = this.entries.findIndex((entry) => entry.key === key);
        if (index < 0) return undefined;
        const [entry] = this.entries.splice(index, 1);
        this.clearTimer(entry);
        return entry;
    }

    private invoke(callback: (() => void) | undefined, label: string): void {
        if (!callback) return;
        try {
            callback();
        } catch (error) {
            asbError('notification/stack', `Notification ${label} callback failed:`, error);
        }
    }
}
