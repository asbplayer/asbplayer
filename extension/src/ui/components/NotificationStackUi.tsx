import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { PaletteMode } from '@mui/material/styles';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import Button from '@mui/material/Button';
import Alert from '@project/common/app/ui/components/Alert';
import type { AlertNotification, AlertNotificationCloseReason } from '@project/common/app/ui/components/Alert';
import { createTheme } from '@project/common/ui/theme';
import type { NotificationViewEntry } from '@project/extension/src/services/notification-stack-controller';
import UpdateAlertContent from '@project/extension/src/ui/components/UpdateAlertContent';

interface Props {
    readonly themeType: PaletteMode;
    readonly notifications: readonly NotificationViewEntry[];
    readonly anchor?: 'top' | 'bottom';
    readonly maxWidth?: number;
    readonly onDismiss: (key: string) => void;
    readonly onAction: (key: string) => void;
    readonly onHoverStart: (key: string) => void;
    readonly onHoverEnd: (key: string) => void;
    readonly onResize: (width: number, height: number) => void;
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
    const theme = useMemo(() => createTheme(themeType), [themeType]);
    const containerRef = useRef<HTMLDivElement>(null);
    const onResizeRef = useRef(onResize);
    onResizeRef.current = onResize;
    const lastSizeRef = useRef({ width: -1, height: -1 });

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
    }, [notifications, maxWidth, anchor, reportSize]);

    const handleHoverStart = useCallback(
        (key?: string) => {
            if (key !== undefined) onHoverStart(key);
        },
        [onHoverStart]
    );
    const handleHoverEnd = useCallback(
        (key?: string) => {
            if (key !== undefined) onHoverEnd(key);
        },
        [onHoverEnd]
    );
    const handleNotificationClose = useCallback(
        (key: string | undefined, reason: AlertNotificationCloseReason) => {
            if (key !== undefined && reason === 'dismiss') onDismiss(key);
        },
        [onDismiss]
    );
    const alertNotifications = useMemo<AlertNotification[]>(
        () =>
            notifications.map((entry) => ({
                key: entry.key,
                severity: entry.severity,
                message: entry.updateAlert ? (
                    <UpdateAlertContent version={entry.updateAlert.version} href={entry.updateAlert.href} />
                ) : entry.locKey !== undefined ? (
                    { locKey: entry.locKey, replacements: entry.replacements ?? {} }
                ) : (
                    (entry.text ?? '')
                ),
                action: entry.action ? (
                    <Button color="inherit" size="small" onClick={() => onAction(entry.key)}>
                        {entry.action.label}
                    </Button>
                ) : undefined,
            })),
        [notifications, onAction]
    );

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
                    <Alert
                        inline
                        open
                        dismissible
                        disableAutoHide
                        closeOmittedKeyedNotifications
                        useAppLogo
                        notifications={alertNotifications}
                        onNotificationClose={handleNotificationClose}
                        onMouseEnter={handleHoverStart}
                        onMouseLeave={handleHoverEnd}
                        onFocus={handleHoverStart}
                        onBlur={handleHoverEnd}
                        onClose={() => {}}
                    />
                </div>
            </div>
        </ThemeProvider>
    );
}
