import type { Command, Message } from '@project/common';
import { asbError } from '@project/common/util/log';
import type { CommandHandler } from '@project/extension/src/handlers/command-handler';
import { errorReply } from '@project/extension/src/services/messaging';

type Route = { handlersByCommand: Map<string, CommandHandler>; fallback?: CommandHandler };

/**
 * Routes the runtime messages the background receives to their handlers.
 *
 * - Each sender has at most one handler per command, plus at most one catch-all (`command: null`) for
 *   that sender's commands without their own handler. Registration order does not matter: a duplicate
 *   throws when the dispatcher is created.
 * - Every message routed to a handler gets exactly one reply. `runtime.sendMessage` reaches every
 *   extension page as well as the background, and when no listener replies, Chromium settles the
 *   sender's promise only once all of them have handled the message, so one unresponsive page would
 *   stall the sender. A handler that replies asynchronously returns `true`. Otherwise the dispatcher
 *   replies with `undefined` as soon as the handler returns, or with `errorReply` when it throws.
 * - A handler that returns `true` must call `sendResponse` on every path, replying with `errorReply`
 *   from services/messaging.ts on failure. This cannot be checked here. The one exception is a message
 *   that another receiver answers itself, such as an extension page hosting its own video: the
 *   handler returns `true` without replying so that the dispatcher does not answer first.
 */
export function createCommandDispatcher(handlers: readonly CommandHandler[]) {
    const routesBySender = new Map<string, Route>();

    for (const handler of handlers) {
        for (const sender of typeof handler.sender === 'string' ? [handler.sender] : handler.sender) {
            let route = routesBySender.get(sender);

            if (!route) {
                route = { handlersByCommand: new Map() };
                routesBySender.set(sender, route);
            }

            if (handler.command === null) {
                if (route.fallback) {
                    throw new Error(`More than one catch-all handler for sender '${sender}'`);
                }

                route.fallback = handler;
            } else {
                if (route.handlersByCommand.has(handler.command)) {
                    throw new Error(`More than one handler for command '${handler.command}' from '${sender}'`);
                }

                route.handlersByCommand.set(handler.command, handler);
            }
        }
    }

    return (
        request: Command<Message>,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response?: unknown) => void
    ): true | undefined => {
        const route = routesBySender.get(request?.sender);
        const handler = route && (route.handlersByCommand.get(request.message?.command) ?? route.fallback);

        if (!handler) return;

        let replied = false;
        const reply = (response?: unknown) => {
            if (replied) return;
            replied = true;
            sendResponse(response);
        };

        try {
            if (handler.handle(request, sender, reply) === true) return true;
        } catch (error) {
            asbError('messaging', `Handler for '${request.message?.command}' from '${request.sender}' failed:`, error);
            reply(errorReply(error));
        }

        reply();
    };
}
