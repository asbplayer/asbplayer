import { asbError } from '@project/common/log';
import type { HttpPostMessage, Message, TabToExtensionCommand, VideoToExtensionCommand } from '@project/common';
import { request } from '@project/extension/src/services/messaging';

export interface FetchOptions {
    videoSrc?: string;
    allowedFetchUrl?: string;
}

export default class FrameBridgeClient {
    private readonly frame: HTMLIFrameElement;
    private readonly fetchOptions?: FetchOptions;

    private frameId?: string;
    private windowMessageListener?: (event: MessageEvent) => void;
    private cancelPendingBind?: (error: Error) => void;
    private serverMessageListener?: (message: any) => Promise<void>;

    constructor(frame: HTMLIFrameElement, fetchOptions?: FetchOptions) {
        this.frame = frame;
        this.fetchOptions = fetchOptions;
    }

    updateState(state: any) {
        if (!this.frameId) {
            throw new Error('Attempted to update state when frame is not ready');
        }

        this.frame.contentWindow?.postMessage(
            {
                sender: 'asbplayer-video',
                message: {
                    command: 'sendClientMessage',
                    message: {
                        command: 'updateState',
                        state: state,
                    },
                    frameId: this.frameId,
                },
            },
            '*'
        );
    }

    sendMessage(message: any) {
        if (!this.frameId) {
            throw new Error('Attempted to send message when frame is not ready');
        }

        this.frame.contentWindow?.postMessage(
            {
                sender: 'asbplayer-video',
                message: {
                    command: 'sendClientMessage',
                    message: message,
                    frameId: this.frameId,
                },
            },
            '*'
        );
    }

    onMessage(listener: (message: Message) => void) {
        this.serverMessageListener = async (message) => listener(message);
    }

    unbind() {
        this.cancelPendingBind?.(new DOMException('Frame binding was cancelled', 'AbortError'));
        if (this.windowMessageListener) {
            window.removeEventListener('message', this.windowMessageListener);
            this.windowMessageListener = undefined;
        }

        this.frameId = undefined;
        this.serverMessageListener = undefined;
    }

    bind(): Promise<void> {
        return new Promise((resolve, reject) => {
            this.windowMessageListener = (event) => {
                if (event.source !== this.frame.contentWindow || event.data?.sender !== 'asbplayer-frame') {
                    return;
                }

                const message = event.data.message;

                switch (message?.command) {
                    case 'ready':
                        if (typeof message.frameId !== 'string' || !message.frameId) return;
                        this.frameId = message.frameId;
                        clearTimeout(timeout);
                        this.cancelPendingBind = undefined;
                        resolve();
                        break;
                    case 'onServerMessage':
                        if (message.message.command === 'http-post') {
                            this._resolveHttpPost(message.message as HttpPostMessage);
                        } else {
                            if (this.serverMessageListener) {
                                void this.serverMessageListener(message.message).catch((error) =>
                                    asbError('bridge', error)
                                );
                            }
                        }
                        break;
                }
            };

            const timeout = setTimeout(() => {
                this.cancelPendingBind?.(new DOMException('Timed out waiting for frame to be ready', 'TimeoutError'));
            }, 10000);
            this.cancelPendingBind = (error) => {
                clearTimeout(timeout);
                this.cancelPendingBind = undefined;
                reject(error);
            };
            window.addEventListener('message', this.windowMessageListener);
        });
    }

    _resolveHttpPost(message: HttpPostMessage) {
        if (this.fetchOptions === undefined) {
            return;
        }

        if (this.fetchOptions.allowedFetchUrl === undefined || message.url !== this.fetchOptions.allowedFetchUrl) {
            return;
        }

        let httpPostCommand: VideoToExtensionCommand<HttpPostMessage> | TabToExtensionCommand<HttpPostMessage>;
        const httpPostMessage: HttpPostMessage = {
            command: 'http-post',
            url: message.url,
            body: message.body,
            messageId: message.messageId,
        };

        if (this.fetchOptions.videoSrc === undefined) {
            httpPostCommand = {
                sender: 'asbplayer-video-tab',
                message: httpPostMessage,
            };
        } else {
            httpPostCommand = {
                sender: 'asbplayer-video',
                message: httpPostMessage,
                src: this.fetchOptions.videoSrc,
            };
        }

        void request<object | undefined>(httpPostCommand, { timeoutMs: null }) // AnkiConnect can wait for the user
            .then(
                (postResponse) => ({ ...postResponse, messageId: message.messageId }),
                (error) => ({
                    error: error instanceof Error ? error.message : String(error),
                    messageId: message.messageId,
                })
            )
            .then((response) =>
                this.frame.contentWindow?.postMessage(
                    {
                        sender: 'asbplayer-video',
                        message: {
                            command: 'sendClientMessage',
                            message: response,
                            frameId: this.frameId,
                        },
                    },
                    '*'
                )
            );
    }
}
