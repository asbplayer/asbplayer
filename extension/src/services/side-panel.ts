import type { SidePanelLocation } from '@project/common';
import { asbError } from '@project/common/log';

const appRequestedLocationKey = 'sidePanelAppRequestedLocation';
const extensionRequestedLocationKey = 'sidePanelExtensionRequestedLocation';

const reconnectDelayMs = 250;

/** Register before the first heartbeat so the background can reply directly to this panel. */
export const connectSidePanel = (asbplayerId: string) => {
    const currentWindow = browser.windows.getCurrent();
    let port: Browser.runtime.Port | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
        const connection = browser.runtime.connect({ name: `asbplayer-side-panel-${asbplayerId}` });
        port = connection;
        connection.onMessage.addListener((command) => window.postMessage(command));
        connection.onDisconnect.addListener(() => {
            if (port !== connection) return;
            port = undefined;
            // The background service worker can restart while the panel stays open.
            if (browser.runtime?.id) reconnect = setTimeout(connect, reconnectDelayMs);
        });
        void currentWindow
            .then(({ id }) => {
                if (port === connection) connection.postMessage({ windowId: id });
            })
            .catch((error) => asbError('side-panel', 'Failed to register the panel window:', error));
    };

    connect();
    return () => {
        clearTimeout(reconnect);
        const connection = port;
        port = undefined;
        connection?.disconnect();
    };
};

export const setAppRequestedLocation = async (location: SidePanelLocation) => {
    await setRequestedLocation(appRequestedLocationKey, location);
};

export const setExtensionRequestedLocation = async (location: SidePanelLocation) => {
    await setRequestedLocation(extensionRequestedLocationKey, location);
};

export const clearExtensionRequestedLocation = async () => {
    await browser.storage.local.remove(extensionRequestedLocationKey);
};

const setRequestedLocation = async (key: string, location: SidePanelLocation) => {
    await browser.storage.local.set({ [key]: location });
};

export const getAppRequestedLocation = async (): Promise<SidePanelLocation | undefined> => {
    return getRequestedLocation(appRequestedLocationKey);
};

export const getExtensionRequestedLocation = async (): Promise<SidePanelLocation | undefined> => {
    return getRequestedLocation(extensionRequestedLocationKey);
};

const getRequestedLocation = async (key: string): Promise<SidePanelLocation | undefined> => {
    const value = (await browser.storage.local.get(key))?.[key];
    return value as SidePanelLocation | undefined;
};

export const onAppRequestedAppLocationChanged = (callback: (location?: SidePanelLocation) => void) => {
    return onRequestedLocationChanged(appRequestedLocationKey, callback);
};

export const onExtensionRequestedAppLocationChanged = (callback: (location?: SidePanelLocation) => void) => {
    return onRequestedLocationChanged(extensionRequestedLocationKey, callback);
};

const onRequestedLocationChanged = (key: string, callback: (location?: SidePanelLocation) => void) => {
    const listener = (changes: { [k: string]: Browser.storage.StorageChange }) => {
        for (const k of Object.keys(changes)) {
            if (k === key) {
                callback(changes[k].newValue as SidePanelLocation | undefined);
            }
        }
    };
    browser.storage.local.onChanged.addListener(listener);
    return () => browser.storage.local.onChanged.removeListener(listener);
};
