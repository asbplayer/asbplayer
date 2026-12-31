import React, { useCallback, useEffect, useRef, useState } from 'react';
import { makeStyles } from '@mui/styles';
import MuiAlert from '@mui/material/Alert';
import type { AlertColor } from '@mui/material/Alert';
import Grow from '@mui/material/Grow';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import { deduplicateByKey, remove, update } from '@project/common/app/ui/components/notification-stack';
import type { Stack } from '@project/common/app/ui/components/notification-stack';
import LogoIcon from '@project/common/ui/components/LogoIcon';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

const defaultAutoHideDuration = 3000;

const useAlertStyles = makeStyles(() => ({
    root: {
        display: 'flex',
        justifyContent: 'center',
        width: '100%',
        pointerEvents: 'none',
        zIndex: 2000,
    },
    stack: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        position: 'fixed',
        width: '100%',
        pointerEvents: 'none',
        zIndex: 2000,
    },
    bottom: {
        bottom: '10vh',
    },
    top: {
        top: '10vh',
    },
}));

interface AlertStackProps {
    anchor?: 'top' | 'bottom';
    children: React.ReactNode;
}

export function AlertStack({ anchor, children }: AlertStackProps) {
    const classes = useAlertStyles();
    const anchorClass = anchor === 'bottom' ? classes.bottom : classes.top;
    return <div className={`${classes.stack} ${anchorClass}`}>{children}</div>;
}

interface Props {
    /** Render inside a shared AlertStack instead of positioning a separate stack. */
    inline?: boolean;
    /** Show a close button, including for persistent notifications. */
    dismissible?: boolean;
    open: boolean;
    autoHideDuration?: number;
    useAppLogo: boolean;
    /** Called once the Alert has no remaining notifications. */
    onClose: () => void;
    /** Called when a specific notification closes, with its key and reason. */
    onNotificationClose?: (key: string | undefined, reason: AlertNotificationCloseReason) => void;
    /** Receives the notification key when rendered from notifications. */
    onMouseEnter?: (key?: string) => void;
    /** Receives the notification key when rendered from notifications. */
    onMouseLeave?: (key?: string) => void;
    /** Receives the notification key when focus enters a notification. */
    onFocus?: (key?: string) => void;
    /** Receives the notification key when focus leaves a notification. */
    onBlur?: (key?: string) => void;
    severity?: AlertColor | undefined;
    disableAutoHide?: boolean;
    anchor?: 'top' | 'bottom';
    /**
     * Treat `notifications` as the complete current keyed set:
     * close keyed entries that are absent from the latest prop.
     */
    closeOmittedKeyedNotifications?: boolean;
    children?: React.ReactNode;
    notifications?: readonly AlertNotification[];
}

interface LocalizableMessage {
    locKey: string;
    replacements: { [key: string]: any };
}

type LazyLocalizableMessage = (t: TFunction) => React.ReactNode;

type Message = React.ReactNode | LocalizableMessage | LazyLocalizableMessage;

export type AlertNotificationCloseReason = 'dismiss' | 'timeout';

export interface AlertNotification {
    key?: string;
    message: Message;
    severity: AlertColor | undefined;
    autoHideDuration?: number;
    action?: React.ReactNode;
}

interface AlertNotificationValue {
    notificationKey?: string;
    autoHideResetKey: number;
    children: React.ReactNode;
    severity: AlertColor | undefined;
    autoHideDuration?: number;
    disableAutoHide: boolean;
    open: boolean;
    action?: React.ReactNode;
}

const messageToReactNode = (children: Message, t: TFunction): React.ReactNode => {
    if (typeof children === 'object' && children !== null && 'locKey' in children) {
        // Dynamic (non-literal) key + loose options bag widens i18next's return type; it's a string here.
        return t(children.locKey, children.replacements) as string;
    }
    if (typeof children === 'function') {
        return children(t);
    }
    return children;
};

function toAlertNotification(
    notification: AlertNotification,
    disableAutoHide: boolean | undefined,
    autoHideResetKey: number,
    t: TFunction
): AlertNotificationValue {
    return {
        notificationKey: notification.key,
        autoHideResetKey,
        children: messageToReactNode(notification.message, t),
        severity: notification.severity,
        autoHideDuration: notification.autoHideDuration,
        disableAutoHide: disableAutoHide ?? false,
        open: true,
        action: notification.action,
    };
}

interface AlertItemProps extends AlertNotificationValue {
    id: number;
    open: boolean;
    autoHideDuration: number;
    useAppLogo: boolean;
    dismissible: boolean;
    action?: React.ReactNode;
    onNotificationClose?: (key: string | undefined, reason: AlertNotificationCloseReason) => void;
    onClose: (id: number) => void;
    onExitedAnimation: (id: number) => void;
    onMouseEnter?: (key?: string) => void;
    onMouseLeave?: (key?: string) => void;
    onFocus?: (key?: string) => void;
    onBlur?: (key?: string) => void;
}

function AlertItem({
    id,
    notificationKey,
    open,
    autoHideDuration,
    useAppLogo,
    dismissible,
    autoHideResetKey,
    onClose,
    onExitedAnimation,
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
    children,
    severity,
    disableAutoHide,
    action,
    onNotificationClose,
}: AlertItemProps) {
    const classes = useAlertStyles();
    const { t } = useTranslation();
    const closeText = t('action.close');
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const onNotificationCloseRef = useRef(onNotificationClose);
    onNotificationCloseRef.current = onNotificationClose;
    const closeReportedRef = useRef(false);

    useEffect(() => {
        if (open) closeReportedRef.current = false;
    }, [open]);

    const reportClose = useCallback(
        (reason: AlertNotificationCloseReason) => {
            if (closeReportedRef.current) return;
            closeReportedRef.current = true;
            onNotificationCloseRef.current?.(notificationKey, reason);
            onCloseRef.current(id);
        },
        [id, notificationKey]
    );

    useEffect(() => {
        if (!open || disableAutoHide) {
            return;
        }

        const timeout = setTimeout(() => reportClose('timeout'), autoHideDuration);
        return () => clearTimeout(timeout);
    }, [autoHideDuration, autoHideResetKey, disableAutoHide, open, reportClose]);

    const handleClose = () => reportClose('dismiss');
    const alertAction =
        action != null && dismissible ? (
            <>
                {action}
                <IconButton size="small" aria-label={closeText} title={closeText} color="inherit" onClick={handleClose}>
                    <CloseIcon fontSize="small" />
                </IconButton>
            </>
        ) : (
            action
        );

    const handleFocus = (event: React.FocusEvent<HTMLDivElement>) => {
        if (onFocus === undefined || event.currentTarget.contains(event.relatedTarget)) {
            return;
        }

        onFocus(notificationKey);
    };

    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
        if (onBlur === undefined || event.currentTarget.contains(event.relatedTarget)) {
            return;
        }

        onBlur(notificationKey);
    };

    return (
        <div className={classes.root} onFocus={handleFocus} onBlur={handleBlur}>
            <Grow in={open} onExited={() => onExitedAnimation(id)}>
                <MuiAlert
                    severity={severity}
                    onClose={dismissible && action == null ? handleClose : undefined}
                    icon={useAppLogo ? <LogoIcon fontSize="small" /> : undefined}
                    onMouseEnter={onMouseEnter === undefined ? undefined : () => onMouseEnter(notificationKey)}
                    onMouseLeave={onMouseLeave === undefined ? undefined : () => onMouseLeave(notificationKey)}
                    action={alertAction}
                    style={{ pointerEvents: 'auto' }}
                    sx={{ '& .MuiAlert-message': { whiteSpace: 'pre-line' } }}
                >
                    {children}
                </MuiAlert>
            </Grow>
        </div>
    );
}

function alertNotificationsEqual(first: readonly AlertNotification[], second: readonly AlertNotification[]): boolean {
    return (
        first.length === second.length &&
        first.every(
            (notification, index) =>
                notification.key === second[index].key &&
                Object.is(notification.message, second[index].message) &&
                notification.severity === second[index].severity &&
                notification.autoHideDuration === second[index].autoHideDuration &&
                Object.is(notification.action, second[index].action)
        )
    );
}

/** Keeps unkeyed notifications and retains only the latest occurrence of each keyed notification. */
function deduplicateAlertNotifications(notifications: readonly AlertNotification[]): AlertNotification[] {
    return deduplicateByKey(notifications, (notification) => notification.key);
}

function alertNotificationValuesEqual(first: AlertNotificationValue, second: AlertNotificationValue): boolean {
    return (
        first.notificationKey === second.notificationKey &&
        first.open === second.open &&
        Object.is(first.children, second.children) &&
        first.severity === second.severity &&
        first.autoHideDuration === second.autoHideDuration &&
        first.disableAutoHide === second.disableAutoHide &&
        Object.is(first.action, second.action)
    );
}

/**
 * Adds new notifications while removing older entries with matching keys. A keyed notification that remains at the
 * same position updates that stack entry in place so its position and exit animation are preserved. Keyed entries
 * omitted from the latest notifications prop are closed so controlled stacks can remove entries.
 */
function updateAlertNotificationStack({
    current,
    newNotifications,
    closeOmittedKeyedNotifications,
    singleton,
}: {
    readonly current: readonly Stack<AlertNotificationValue>[];
    readonly newNotifications: readonly Stack<AlertNotificationValue>[];
    readonly closeOmittedKeyedNotifications: boolean;
    readonly singleton: boolean;
}): Stack<AlertNotificationValue>[] {
    if (singleton) {
        if (newNotifications.length === 0) return [...current];

        const existing = current[0];
        const next = newNotifications[0];

        return existing === undefined
            ? [...newNotifications]
            : [{ id: existing.id, value: { ...next.value, autoHideResetKey: existing.value.autoHideResetKey } }];
    }

    const currentByKey = new Map<string, Stack<AlertNotificationValue>>();
    for (const notification of current) {
        const key = notification.value.notificationKey;
        if (key !== undefined && notification.value.open) currentByKey.set(key, notification);
    }

    const incomingKeys = new Set<string>();
    const notificationsToAdd = newNotifications.map((notification) => {
        const key = notification.value.notificationKey;
        if (key === undefined) return notification;
        incomingKeys.add(key);
        const currentNotification = currentByKey.get(key);
        if (currentNotification === undefined) return notification;
        if (alertNotificationValuesEqual(currentNotification.value, notification.value)) {
            return currentNotification;
        }
        return { id: currentNotification.id, value: notification.value };
    });

    const closing: { index: number; entry: Stack<AlertNotificationValue> }[] = [];
    const retainedTail: Stack<AlertNotificationValue>[] = [];
    current.forEach((notification, index) => {
        const key = notification.value.notificationKey;
        if (key === undefined) {
            if (notification.value.open) retainedTail.push(notification);
            else closing.push({ index, entry: notification });
            return;
        }
        if (incomingKeys.has(key)) return;
        if (!closeOmittedKeyedNotifications && notification.value.open) {
            retainedTail.push(notification);
            return;
        }
        closing.push({
            index,
            entry: {
                id: notification.id,
                value: { ...notification.value, open: false },
            },
        });
    });

    const result = [...notificationsToAdd, ...retainedTail];
    for (const { index, entry } of closing) {
        result.splice(Math.min(index, result.length), 0, entry);
    }
    return result;
}

export default function Alert(props: Props) {
    const defaultDuration = props.autoHideDuration ?? defaultAutoHideDuration;
    const initialRequestedNotifications = props.open
        ? deduplicateAlertNotifications(props.notifications ?? [{ message: props.children, severity: props.severity }])
        : [];
    const { t } = useTranslation();
    const initialNotifications = initialRequestedNotifications
        .map((notification, index) => ({
            id: index,
            value: toAlertNotification(notification, props.disableAutoHide, index, t),
        }))
        .filter((notif) => !!notif.value.children);
    const [notifications, setNotifications] = useState<Stack<AlertNotificationValue>[]>(initialNotifications);
    const nextNotificationIdRef = useRef(initialNotifications.length);
    const previousPropsRef = useRef<readonly AlertNotification[] | undefined>(
        props.open ? initialRequestedNotifications : undefined
    );
    const hadNotificationsRef = useRef(initialNotifications.length > 0);
    const onCloseRef = useRef(props.onClose);
    onCloseRef.current = props.onClose;

    const closeNotification = useCallback((id: number) => {
        setNotifications((current) => update(current, id, (item) => ({ ...item, open: false })));
    }, []);

    const removeNotification = useCallback((id: number) => setNotifications((current) => remove(current, id)), []);

    useEffect(() => {
        if (props.open && notifications.length === 0 && hadNotificationsRef.current) {
            onCloseRef.current();
        }
    }, [notifications.length, props.open]);

    useEffect(() => {
        if (!props.open) {
            previousPropsRef.current = undefined;
            hadNotificationsRef.current = false;
            if (notifications.length) setNotifications([]);
            return;
        }

        const currentNotifications = deduplicateAlertNotifications(
            props.notifications ?? [{ message: props.children, severity: props.severity }]
        );
        const previousNotifications = previousPropsRef.current;
        const changed =
            previousNotifications === undefined ||
            !alertNotificationsEqual(previousNotifications, currentNotifications) ||
            (notifications.length > 0 && notifications[0].value.disableAutoHide !== (props.disableAutoHide ?? false));

        if (changed) {
            if (currentNotifications.length > 0) {
                hadNotificationsRef.current = true;
            }
            const newNotifications = currentNotifications
                .map((notification) => {
                    const id = nextNotificationIdRef.current++;
                    return { id, value: toAlertNotification(notification, props.disableAutoHide, id, t) };
                })
                .filter((notif) => !!notif.value.children);
            setNotifications((current) => {
                const next = updateAlertNotificationStack({
                    current,
                    newNotifications,
                    closeOmittedKeyedNotifications: props.closeOmittedKeyedNotifications ?? false,
                    singleton: props.notifications === undefined,
                });
                return next.length === current.length && next.every((entry, index) => entry === current[index])
                    ? current
                    : next;
            });
        }
        previousPropsRef.current = currentNotifications;
    }, [
        props.open,
        props.notifications,
        props.children,
        props.severity,
        props.disableAutoHide,
        props.closeOmittedKeyedNotifications,
        notifications,
        t,
    ]);

    const items = notifications.map((notification) => (
        <AlertItem
            {...notification.value}
            key={notification.id}
            id={notification.id}
            autoHideDuration={notification.value.autoHideDuration ?? defaultDuration}
            useAppLogo={props.useAppLogo}
            dismissible={props.dismissible ?? false}
            onClose={closeNotification}
            onNotificationClose={props.onNotificationClose}
            onExitedAnimation={removeNotification}
            onMouseEnter={props.onMouseEnter}
            onMouseLeave={props.onMouseLeave}
            onFocus={props.onFocus}
            onBlur={props.onBlur}
            open={notification.value.open && props.open}
        />
    ));
    return props.inline ? <>{items}</> : <AlertStack anchor={props.anchor}>{items}</AlertStack>;
}
