import type { Command, Message } from '@project/common';

/**
 * Extension messaging. Lint routes every `runtime.sendMessage` and `tabs.sendMessage` through these
 * helpers, so each call site states whether it waits for a reply.
 *
 * How the browser settles a message:
 * - `runtime.sendMessage` reaches the background and every extension page: side panel, settings, popup,
 *   offscreen document and extension frames. `tabs.sendMessage` reaches the frames of one tab.
 * - The sender's promise settles with the first reply. When no listener replies, it settles only once
 *   every receiver has handled the message, so a single unresponsive page can hold it indefinitely.
 *
 * Choosing a helper:
 * - `send` and `sendToTab` deliver notifications. Nothing waits for them, and failed deliveries, most
 *   often a missing receiver, are ignored.
 * - `request` and `requestFromTab` are for callers that need the receiver's answer or confirmation that
 *   it handled the message. Exactly one receiver must reply, on every path. Background handlers get a
 *   reply from the command dispatcher unless they return `true`, which commits them to replying
 *   themselves. Receivers report a failure by replying with `errorReply(error)`, which rejects the
 *   request.
 * - Requests time out after `defaultRequestTimeoutMs` so that a receiver that never replies surfaces
 *   as an error naming the command. Pass `timeoutMs: null` only when the work legitimately depends on
 *   the user or on the size of the content, such as encoding a recording or waiting for AnkiConnect.
 */

const defaultRequestTimeoutMs = 60_000;

export interface RequestOptions {
    /** Milliseconds to wait for the reply, or `null` to wait as long as the receiver takes. */
    readonly timeoutMs?: number | null;
}

interface ErrorReply {
    readonly asbplayerError: string;
}

// Generic over the command, so that a command literal can carry fields beyond Command, such as `src`
export function send<C extends Command<Message>>(command: C): void {
    ignoreFailure(dispatch(() => browser.runtime.sendMessage(command)));
}

export function sendToTab<C extends Command<Message>>(
    tabId: number,
    command: C,
    { frameId }: { frameId?: number } = {}
): void {
    ignoreFailure(dispatchToTab(tabId, command, frameId));
}

export function request<R, C extends Command<Message> = Command<Message>>(
    command: C,
    options: RequestOptions = {}
): Promise<R> {
    return awaitReply(
        command,
        dispatch(() => browser.runtime.sendMessage(command)),
        options
    );
}

export function requestFromTab<R, C extends Command<Message> = Command<Message>>(
    tabId: number,
    command: C,
    { frameId, ...options }: RequestOptions & { frameId?: number } = {}
): Promise<R> {
    return awaitReply(command, dispatchToTab(tabId, command, frameId), options);
}

/** The reply a receiver sends when it cannot handle a request. */
export function errorReply(error: unknown): ErrorReply {
    return { asbplayerError: error instanceof Error ? error.message : String(error) };
}

/** Turns a synchronous throw from the browser API, such as when the extension context is invalidated, into a rejection */
function dispatch(sendMessage: () => Promise<unknown>): Promise<unknown> {
    try {
        return Promise.resolve(sendMessage());
    } catch (error) {
        return Promise.reject(error);
    }
}

function dispatchToTab(tabId: number, command: Command<Message>, frameId: number | undefined) {
    return dispatch(() =>
        frameId === undefined
            ? browser.tabs.sendMessage(tabId, command)
            : browser.tabs.sendMessage(tabId, command, { frameId })
    );
}

function ignoreFailure(delivery: Promise<unknown>) {
    void delivery.catch(() => undefined);
}

async function awaitReply<R>(
    command: Command<Message>,
    reply: Promise<unknown>,
    { timeoutMs = defaultRequestTimeoutMs }: RequestOptions
): Promise<R> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
        if (timeoutMs === null) return;
        timeout = setTimeout(
            () => reject(new Error(`No reply to '${command.message.command}' within ${timeoutMs} ms`)),
            timeoutMs
        );
    });

    try {
        const response = await Promise.race([reply, timedOut]);
        if (isErrorReply(response)) throw new Error(response.asbplayerError);
        return response as R;
    } finally {
        clearTimeout(timeout);
    }
}

function isErrorReply(response: unknown): response is ErrorReply {
    return typeof (response as Partial<ErrorReply> | undefined)?.asbplayerError === 'string';
}
