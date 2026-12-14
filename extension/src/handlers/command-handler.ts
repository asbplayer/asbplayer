import type { Command, Message } from '@project/common';

export interface CommandHandler {
    sender: string | string[];
    command: string | null;
    /**
     * See command-dispatcher.ts for the reply contract. An async handler gets no `sendResponse`: the
     * dispatcher replies as soon as it returns its promise, so a later reply would be lost.
     */
    handle:
        | ((
              command: Command<Message>,
              sender: Browser.runtime.MessageSender,
              sendResponse: (response?: any) => void
          ) => boolean | undefined)
        | ((command: Command<Message>, sender: Browser.runtime.MessageSender) => Promise<unknown>);
}
