import { asbError } from '@project/common/util/log';

/**
 * Prevents concurrent calls to recreate(), since interleaving calls could call `create`
 * twice in a row for the same ID and throw an error.
 */
let currentPromise: Promise<void> | undefined;

export const recreateContextMenuItems = () => {
    currentPromise ??= recreate()
        .catch((e) => asbError('context-menus', 'Failed to create context menu items:', e))
        .finally(() => {
            currentPromise = undefined;
        });
};

const recreate = async () => {
    if (browser.contextMenus === undefined) {
        return;
    }

    await browser.contextMenus.removeAll();
    browser.contextMenus.create({
        id: 'load-subtitles',
        title: browser.i18n.getMessage('contextMenuLoadSubtitles'),
        contexts: ['page', 'video'],
    });
    browser.contextMenus.create({
        id: 'mine-subtitle',
        title: browser.i18n.getMessage('contextMenuMineSubtitle'),
        contexts: ['page', 'video'],
    });
};
