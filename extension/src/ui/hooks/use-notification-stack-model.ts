import type {
    NotificationStackModel,
    NotificationStackToVideoCommand,
    RequestNotificationStackModelMessage,
    UpdateNotificationStackModelMessage,
    VideoToNotificationStackCommand,
} from '@project/common';
import { asbLog } from '@project/common/log';
import { request } from '@project/extension/src/services/messaging';
import { useEffect, useRef, useState } from 'react';

export const useNotificationStackModel = () => {
    const [stackId] = useState(() => new URLSearchParams(window.location.search).get('stackId'));
    const [model, setModel] = useState<NotificationStackModel>();
    const [isActive, setIsActive] = useState(true);
    const modelPublishedRef = useRef(false);

    useEffect(() => {
        if (!stackId) {
            return;
        }

        modelPublishedRef.current = false;

        const requestModel = async () => {
            if (cancelled || modelPublishedRef.current) return;
            const command: NotificationStackToVideoCommand<RequestNotificationStackModelMessage> = {
                sender: 'asbplayer-notification-stack-to-video',
                message: {
                    command: 'request-notification-stack-model',
                    stackId,
                },
            };
            const initialModel = await request<NotificationStackModel | undefined>(command);
            if (cancelled) return;
            if (initialModel === undefined) {
                throw new Error('No notification stack model response');
            }
            if (initialModel.stackId !== stackId) {
                setIsActive(false);
                return;
            }
            if (modelPublishedRef.current) return;
            setModel(initialModel);
        };

        let timeout: ReturnType<typeof setTimeout> | undefined;
        let cancelled = false;
        const init = async () => {
            try {
                if (cancelled) return;
                await requestModel();
            } catch (e) {
                if (cancelled || modelPublishedRef.current) return;
                asbLog(
                    'notification-stack',
                    'Failed to request notification stack model, retrying in 1s. Message: ' +
                        (e instanceof Error ? e.message : String(e))
                );
                timeout = setTimeout(() => {
                    void init();
                }, 1000);
            }
        };

        void init();

        return () => {
            if (timeout !== undefined) clearTimeout(timeout);
            cancelled = true;
        };
    }, [stackId]);

    useEffect(() => {
        if (!stackId) {
            return;
        }

        const listener = (message: any) => {
            if (message?.sender !== 'asbplayer-video-to-notification-stack') {
                return;
            }
            const command = message as VideoToNotificationStackCommand<UpdateNotificationStackModelMessage>;
            if (command.message?.model?.stackId !== stackId) {
                return;
            }
            modelPublishedRef.current = true;
            setModel(command.message.model);
            setIsActive(true);
        };
        browser.runtime.onMessage.addListener(listener);
        return () => browser.runtime.onMessage.removeListener(listener);
    }, [stackId]);

    return { model, isActive: stackId !== null && isActive };
};
