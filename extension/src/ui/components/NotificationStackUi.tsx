import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PaletteMode } from '@mui/material/styles';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import Button from '@mui/material/Button';
import type { NotificationStackEntry } from '@project/common';
import { AlertItem } from '@project/common/app/ui/components/Alert';
import { createTheme } from '@project/common/ui/theme';
import UpdateAlertContent from '@project/extension/src/ui/components/UpdateAlertContent';
import { useTranslation } from 'react-i18next';

interface Props {
    readonly themeType: PaletteMode;
    readonly notifications: readonly NotificationStackEntry[];
    readonly anchor?: 'top' | 'bottom';
    readonly maxWidth?: number;
    readonly onDismiss: (key: string) => void;
    readonly onAction: (key: string) => void;
    readonly onHoverStart: (key: string) => void;
    readonly onHoverEnd: (key: string) => void;
    readonly onResize: (width: number, height: number) => void;
}

interface DisplayedEntry {
    readonly entry: NotificationStackEntry;
    readonly open: boolean;
}

function reconcileDisplayedEntries(
    current: readonly DisplayedEntry[],
    incoming: readonly NotificationStackEntry[]
): DisplayedEntry[] {
    const incomingKeys = new Set(incoming.map((entry) => entry.key));
    const result: DisplayedEntry[] = incoming.map((entry) => ({ entry, open: true }));

    current.forEach((item, index) => {
        if (!incomingKeys.has(item.entry.key)) {
            result.splice(Math.min(index, result.length), 0, { entry: item.entry, open: false });
        }
    });

    return result;
}

export default function NotificationStackUi({
    themeType,
    notifications,
    anchor = 'bottom',
    maxWidth,
    onDismiss,
    onAction,
    onHoverStart,
    onHoverEnd,
    onResize,
}: Props) {
    const { t } = useTranslation();
    const theme = useMemo(() => createTheme(themeType), [themeType]);
    const containerRef = useRef<HTMLDivElement>(null);
    const onResizeRef = useRef(onResize);
    onResizeRef.current = onResize;
    const lastSizeRef = useRef({ width: -1, height: -1 });
    const [displayedEntries, setDisplayedEntries] = useState<DisplayedEntry[]>(() =>
        notifications.map((entry) => ({ entry, open: true }))
    );
    const prevNotificationsRef = useRef(notifications);

    useEffect(() => {
        if (prevNotificationsRef.current === notifications) return;
        prevNotificationsRef.current = notifications;
        setDisplayedEntries((current) => reconcileDisplayedEntries(current, notifications));
    }, [notifications]);

    const removeExited = useCallback((key: string) => {
        setDisplayedEntries((current) => current.filter((item) => item.entry.key !== key || item.open));
    }, []);

    const reportSize = useCallback(() => {
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const width = Math.ceil(rect.width);
        const height = Math.ceil(rect.height);
        if (width === lastSizeRef.current.width && height === lastSizeRef.current.height) return;
        lastSizeRef.current = { width, height };
        onResizeRef.current(width, height);
    }, []);

    useLayoutEffect(() => {
        reportSize();
        const container = containerRef.current;
        if (!container || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => reportSize());
        observer.observe(container);
        return () => observer.disconnect();
    }, [displayedEntries, maxWidth, anchor, reportSize]);

    const hoveredKeysRef = useRef(new Set<string>());
    const focusedKeysRef = useRef(new Set<string>());

    useEffect(() => {
        const activeKeys = new Set(notifications.map((entry) => entry.key));
        for (const key of hoveredKeysRef.current) {
            if (!activeKeys.has(key)) hoveredKeysRef.current.delete(key);
        }
        for (const key of focusedKeysRef.current) {
            if (!activeKeys.has(key)) focusedKeysRef.current.delete(key);
        }
    }, [notifications]);

    const updateInteraction = useCallback(
        (set: Set<string>, key: string, active: boolean) => {
            const wasActive = hoveredKeysRef.current.has(key) || focusedKeysRef.current.has(key);
            if (active) set.add(key);
            else set.delete(key);
            const isActive = hoveredKeysRef.current.has(key) || focusedKeysRef.current.has(key);
            if (!wasActive && isActive) onHoverStart(key);
            else if (wasActive && !isActive) onHoverEnd(key);
        },
        [onHoverStart, onHoverEnd]
    );

    const renderContent = (entry: NotificationStackEntry) => {
        if (entry.updateAlert) {
            return <UpdateAlertContent version={entry.updateAlert.version} href={entry.updateAlert.href} />;
        }
        if (entry.locKey !== undefined) {
            return t(entry.locKey, entry.replacements ?? {});
        }
        return entry.text ?? '';
    };

    return (
        <ThemeProvider theme={theme}>
            <div
                style={{
                    display: 'flex',
                    width: '100vw',
                    height: '100vh',
                    justifyContent: 'center',
                    alignItems: anchor === 'bottom' ? 'flex-end' : 'flex-start',
                    pointerEvents: 'none',
                }}
            >
                <div
                    ref={containerRef}
                    className={`asbplayer-notification-stack-root asbplayer-notification-stack-${anchor}`}
                    style={{
                        display: 'inline-flex',
                        flexDirection: anchor === 'bottom' ? 'column-reverse' : 'column',
                        alignItems: 'center',
                        flexShrink: 0,
                        gap: 8,
                        maxWidth: maxWidth === undefined ? undefined : `${maxWidth}px`,
                        width: 'max-content',
                        pointerEvents: 'none',
                    }}
                >
                    {displayedEntries.map(({ entry, open }) => (
                        <AlertItem
                            key={entry.key}
                            open={open}
                            severity={entry.severity}
                            useAppLogo
                            dismissible
                            action={
                                entry.action ? (
                                    <Button
                                        color="inherit"
                                        size="small"
                                        onClick={() => {
                                            if (open) onAction(entry.key);
                                        }}
                                    >
                                        {entry.action.label}
                                    </Button>
                                ) : undefined
                            }
                            onClose={() => {
                                if (open) onDismiss(entry.key);
                            }}
                            onExited={() => removeExited(entry.key)}
                            onMouseEnter={() => {
                                if (open) updateInteraction(hoveredKeysRef.current, entry.key, true);
                            }}
                            onMouseLeave={() => {
                                if (open) updateInteraction(hoveredKeysRef.current, entry.key, false);
                            }}
                            onFocus={() => {
                                if (open) updateInteraction(focusedKeysRef.current, entry.key, true);
                            }}
                            onBlur={() => {
                                if (open) updateInteraction(focusedKeysRef.current, entry.key, false);
                            }}
                        >
                            {renderContent(entry)}
                        </AlertItem>
                    ))}
                </div>
            </div>
        </ThemeProvider>
    );
}
