import type {
    AuthDeleteMethodMessage,
    AuthLinkOidcBeginMessage,
    AuthLinkOidcFinishMessage,
    AuthLinkPasskeyFinishMessage,
    AuthLoginOidcStartMessage,
    AuthMethod,
    AuthState,
    Command,
    Message,
    PasskeyLinkBeginResponse,
} from '@project/common';
import { asbError } from '@project/common/util/log';
import { errorReply } from '@/services/messaging';
import type { AuthService } from '@/services/auth-service';

export class AuthGetStateHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-get-state';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthState | { asbplayerError: string }) => void
    ) {
        void this._auth.getState().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthStartLoginHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-start-login';

    constructor(
        private readonly _auth: AuthService,
        private readonly _openResultTab?: () => Promise<void>
    ) {}

    handle(
        _command: Command<Message>,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthState | { asbplayerError: string }) => void
    ) {
        void this._auth.startLogin(sender.tab?.id).then(
            async (state) => {
                if (sender.tab?.id === undefined && state.signedIn && this._openResultTab) {
                    try {
                        await this._openResultTab();
                    } catch (error) {
                        asbError('auth', 'Failed to open the account tab:', error);
                    }
                }
                sendResponse(state);
            },
            (error) => sendResponse(errorReply(error))
        );
        return true;
    }
}

export class AuthLogoutHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-logout';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthState | { asbplayerError: string }) => void
    ) {
        void this._auth.logout().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthGetMethodsHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-get-methods';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthMethod[] | { asbplayerError: string }) => void
    ) {
        void this._auth.getAuthMethods().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthDeleteMethodHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-delete-method';

    constructor(private readonly _auth: AuthService) {}

    handle(
        command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: Record<string, never> | { asbplayerError: string }) => void
    ) {
        const { methodId } = command.message as AuthDeleteMethodMessage;
        void this._auth.deleteAuthMethod(methodId).then(
            () => sendResponse({}),
            (error) => sendResponse(errorReply(error))
        );
        return true;
    }
}

export class AuthLinkPasskeyBeginHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-link-passkey-begin';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: PasskeyLinkBeginResponse | { asbplayerError: string }) => void
    ) {
        void this._auth.beginLinkPasskey().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLinkPasskeyFinishHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-link-passkey-finish';

    constructor(private readonly _auth: AuthService) {}

    handle(
        command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthMethod | { asbplayerError: string }) => void
    ) {
        const { ceremonyId, credential } = command.message as AuthLinkPasskeyFinishMessage;
        void this._auth
            .finishLinkPasskey(ceremonyId, credential)
            .then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLogoutEverywhereHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-logout-everywhere';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthState | { asbplayerError: string }) => void
    ) {
        void this._auth.logoutEverywhere().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLinkOidcBeginHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-link-oidc-begin';

    constructor(private readonly _auth: AuthService) {}

    handle(
        command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: string | { asbplayerError: string }) => void
    ) {
        const { provider } = command.message as AuthLinkOidcBeginMessage;
        void this._auth.beginLinkOidc(provider).then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLinkOidcFinishHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-link-oidc-finish';

    constructor(private readonly _auth: AuthService) {}

    handle(
        command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: AuthMethod | { asbplayerError: string }) => void
    ) {
        const { linkFlowId } = command.message as AuthLinkOidcFinishMessage;
        void this._auth.finishLinkOidc(linkFlowId).then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLoginOidcStartHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-login-oidc-start';

    constructor(private readonly _auth: AuthService) {}

    handle(
        command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: string | { asbplayerError: string }) => void
    ) {
        const { provider } = command.message as AuthLoginOidcStartMessage;
        void this._auth.startOidcLogin(provider).then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLoginPasskeyStartHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-login-passkey-start';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (
            response: { ceremonyId: string; options: Record<string, unknown> } | { asbplayerError: string }
        ) => void
    ) {
        void this._auth.startPasskeyLogin().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}

export class AuthLoginPasskeyRegisterStartHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'auth-login-passkey-register-start';

    constructor(private readonly _auth: AuthService) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (
            response: { ceremonyId: string; options: Record<string, unknown> } | { asbplayerError: string }
        ) => void
    ) {
        void this._auth.startPasskeyRegistration().then(sendResponse, (error) => sendResponse(errorReply(error)));
        return true;
    }
}
