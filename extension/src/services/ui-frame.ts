import project from '@project/common/project';
import { isFirefoxBuild } from '@project/extension/src/services/build-flags';
import type { FetchOptions } from '@project/extension/src/services/frame-bridge-client';
import FrameBridgeClient from '@project/extension/src/services/frame-bridge-client';
import { frameColorScheme, frameColorSchemeClass } from '@project/extension/src/services/frame-color-scheme';

export const uiFrameForHtml = (html: (lang: string) => Promise<string>) => {
    return new UiFrame(async (frame: HTMLIFrameElement, lang: string) => {
        const content = await html(lang);
        if (!frame.isConnected) return;
        if (isFirefoxBuild) {
            // Firefox does not allow document.write() into the about:blank iframe.
            frame.srcdoc = content;
        } else {
            // On Chromium, use document.write() since it allows the loading of extension scripts
            // into the iframe without additional work.
            const doc = frame.contentDocument!;
            doc.open();
            doc.write(content);
            doc.close();
        }
    });
};

export const uiFrameForSrc = (src: string) => {
    return new UiFrame(async (frame: HTMLIFrameElement) => {
        const colorScheme = frameColorScheme();
        frame.src = `${src}?colorScheme=${encodeURIComponent(colorScheme)}`;
    });
};

type FrameInitializer = (frame: HTMLIFrameElement, lang: string) => Promise<void>;

export default class UiFrame {
    private readonly _frameInitializer: FrameInitializer;
    private _fetchOptions: FetchOptions | undefined;
    private _client: FrameBridgeClient | undefined;
    private _frame: HTMLIFrameElement | undefined;
    private _language: string = project.defaultLanguage;
    private _dirty = true;
    private _initializing?: Promise<void>;

    constructor(frameInitializer: FrameInitializer) {
        this._frameInitializer = frameInitializer;
    }

    set fetchOptions(fetchOptions: FetchOptions) {
        this._dirty =
            this._dirty ||
            this._fetchOptions?.allowedFetchUrl !== fetchOptions.allowedFetchUrl ||
            this._fetchOptions?.videoSrc !== fetchOptions.videoSrc;
        this._fetchOptions = fetchOptions;
    }

    set language(language: string) {
        this._dirty = this._dirty || this._language !== language;
        this._language = language;
    }

    get hidden() {
        return this._frame === undefined || this._frame.classList.contains('asbplayer-hide');
    }

    get bound() {
        return this.clientIfLoaded !== undefined;
    }

    get frame() {
        return this._frame;
    }

    get clientIfLoaded() {
        return this._initializing ? undefined : this._client;
    }

    async client() {
        await this.bind();
        const client = this.clientIfLoaded;
        if (!client) throw new DOMException('Frame was removed', 'AbortError');
        return client;
    }

    /** Only the caller that created the frame installs its message handler. */
    async bind(): Promise<boolean> {
        if (!this._dirty) {
            await this._initializing;
            return false;
        }

        this.unbind();
        const frame = document.createElement('iframe');
        frame.classList.add('asbplayer-ui-frame', 'asbplayer-hide', frameColorSchemeClass());
        frame.setAttribute('allowtransparency', 'true');
        document.body.appendChild(frame);

        const client = new FrameBridgeClient(frame, this._fetchOptions);
        this._frame = frame;
        this._client = client;
        this._dirty = false;
        this._initializing = this._initialize(frame, client);
        await this._initializing;
        return true;
    }

    private async _initialize(frame: HTMLIFrameElement, client: FrameBridgeClient) {
        try {
            // Listen before the child can announce readiness, including during document.write().
            await Promise.all([client.bind(), this._frameInitializer(frame, this._language)]);
            if (client !== this._client) throw new DOMException('Frame was replaced', 'AbortError');
            this._initializing = undefined;
        } catch (error) {
            if (client === this._client) this.unbind();
            throw error;
        }
    }

    show() {
        if (this.bound) this._frame?.classList.remove('asbplayer-hide');
    }

    hide() {
        this._frame?.classList.add('asbplayer-hide');
        this._frame?.blur();
    }

    unbind() {
        this._dirty = true;
        this._client?.unbind();
        this._frame?.remove();
        this._frame = undefined;
        this._client = undefined;
        this._initializing = undefined;
    }
}
