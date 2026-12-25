import { useCallback } from 'react';
import type {
    NotificationStackEventMessage,
    NotificationStackResizeMessage,
    NotificationStackToVideoCommand,
} from '@project/common';
import project from '@project/common/project';
import { send } from '@project/extension/src/services/messaging';
import NotificationStackUi from '@project/extension/src/ui/components/NotificationStackUi';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import { useNotificationStackModel } from '@project/extension/src/ui/hooks/use-notification-stack-model';
import { useSettings } from '@project/extension/src/ui/hooks/use-settings';
import type { NotificationViewEvent } from '@project/extension/src/services/notification-stack-controller';

export default function NotificationStackUiRoot() {
    const { model, isActive } = useNotificationStackModel();
    const { settings } = useSettings();
    const { initialized } = useI18n({ language: settings?.language ?? project.defaultLanguage });
    const stackId = model?.stackId ?? '';

    const sendEvent = useCallback(
        (event: NotificationViewEvent) => {
            const command: NotificationStackToVideoCommand<NotificationStackEventMessage> = {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-event', stackId, event },
            };
            send(command);
        },
        [stackId]
    );
    const onDismiss = useCallback((key: string) => sendEvent({ type: 'dismiss', key }), [sendEvent]);
    const onAction = useCallback((key: string) => sendEvent({ type: 'action', key }), [sendEvent]);
    const onHoverStart = useCallback((key: string) => sendEvent({ type: 'hover-enter', key }), [sendEvent]);
    const onHoverEnd = useCallback((key: string) => sendEvent({ type: 'hover-leave', key }), [sendEvent]);
    const onResize = useCallback(
        (width: number, height: number) => {
            const command: NotificationStackToVideoCommand<NotificationStackResizeMessage> = {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width, height },
            };
            send(command);
        },
        [stackId]
    );

    if (!settings || !initialized || !isActive || !model) return null;

    return (
        <NotificationStackUi
            themeType={settings.themeType}
            notifications={model.notifications}
            anchor={model.anchor}
            maxWidth={model.maxWidth}
            onDismiss={onDismiss}
            onAction={onAction}
            onHoverStart={onHoverStart}
            onHoverEnd={onHoverEnd}
            onResize={onResize}
        />
    );
}
