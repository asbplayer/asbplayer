import type {
    NotificationStackEntry,
    NotificationStackEvent,
    NotificationStackSeverity,
    NotificationStackUpdateAlert,
} from '@project/common';
import { asbError } from '@project/common/log';
import { NotificationStack } from '@project/common/notifications';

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
    private stack: NotificationStack<Entry>;
    private nextId = 0;
    private disposed = false;

    constructor(
        private readonly view: NotificationStackView,
        options: NotificationStackControllerOptions = {}
    ) {
        this.stack = NotificationStack.empty<Entry>({
            keyOf: (entry) => entry.key,
            eviction: {
                maxVisible: options.maxVisible ?? DEFAULT_MAX_VISIBLE,
                isExempt: (entry) => entry.action !== undefined || entry.evictionExempt,
                preferEvict: (entry) => entry.autoHideDuration !== null,
            },
        });
        this.view.setEventHandler((event) => this.handleViewEvent(event));
        this.view.setReconnectHandler?.(() => this.resetHover());
    }

    notify(input: NotificationInput): string {
        return this.notifyAll([input])[0];
    }

    notifyAll(inputs: readonly NotificationInput[]): string[] {
        if (inputs.length === 0) return [];
        const keys = inputs.map((input) => input.key ?? `notification-${this.nextId++}`);
        if (this.disposed) return keys;

        const entries: Entry[] = [];
        const batchExisting = new Map<string, Entry>();
        for (let i = 0; i < inputs.length; i++) {
            const input = inputs[i];
            const key = keys[i];
            const severity = input.severity ?? 'info';
            const autoHideDuration =
                input.autoHideDuration === undefined
                    ? defaultNotificationAutoHideDurationMs[severity]
                    : input.autoHideDuration;
            const existing = batchExisting.get(key) ?? this.stack.findByKey(key)?.value;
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
            batchExisting.set(key, entry);
            entries.push(entry);
        }

        const { stack, replaced, evicted } = this.stack.pushAll(entries);
        this.stack = stack;
        for (const removed of replaced) this.clearTimer(removed);
        for (const removed of evicted) this.clearTimer(removed);

        const pushedSet = new Set(entries);
        for (const { value: entry } of this.stack.items) {
            if (!pushedSet.has(entry)) continue;
            if (entry.autoHideDuration !== null && !entry.hovered) {
                this.scheduleTimer(entry, entry.autoHideDuration);
            }
        }
        this.render();
        return keys;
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
        for (const { value: entry } of this.stack.items) {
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
        for (const { value: entry } of this.stack.items) this.clearTimer(entry);
        this.stack = this.stack.clear();
        this.view.dispose();
    }

    private handleViewEvent(event: NotificationStackEvent): void {
        if (this.disposed) return;
        const entry = this.stack.findByKey(event.key)?.value;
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
            this.stack.items.map(({ value: entry }) => ({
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
        if (this.disposed || this.stack.findByKey(entry.key)?.value !== entry) return;
        this.removeEntry(entry.key);
        this.render();
        this.invoke(entry.onTimeout, 'timeout');
    }

    private removeEntry(key: string): Entry | undefined {
        const { stack, removed } = this.stack.removeByKey(key);
        this.stack = stack;
        if (removed) this.clearTimer(removed);
        return removed;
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
