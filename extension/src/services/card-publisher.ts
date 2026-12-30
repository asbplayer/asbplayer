import { asbError } from '@project/common/log';
import { humanReadableTime } from '@project/common/util';
import type {
    CardExportedMessage,
    CardModel,
    CardSavedMessage,
    CardUpdatedMessage,
    ExtensionToVideoCommand,
    NotifyErrorMessage,
    ShowAnkiUiMessage,
    ShowCardSelectUiMessage,
} from '@project/common';
import { PostMineAction } from '@project/common';
import type { AnkiSettings, SettingsProvider } from '@project/common/settings';
import { ankiSettingsKeys } from '@project/common/settings';
import { v4 as uuidv4 } from 'uuid';
import { exportCard, DuplicateNoteError } from '@project/common/integrations/anki';
import { CustomFieldTemplateError } from '@project/common/custom-field-template';
import { LocalizedError } from '@project/common/util/localized-error';
import type { CopyHistoryRepository } from '@project/common/copy-history';
import { send, sendToTab } from '@project/extension/src/services/messaging';

export class CardPublisher {
    private readonly _settingsProvider: SettingsProvider;
    private readonly _copyHistoryRepository: CopyHistoryRepository;
    bulkExportCancelled = false;

    constructor(settingsProvider: SettingsProvider, copyHistoryRepository: CopyHistoryRepository) {
        this._settingsProvider = settingsProvider;
        this._copyHistoryRepository = copyHistoryRepository;
    }

    async publish(card: CardModel, postMineAction?: PostMineAction, tabId?: number, src?: string, noteId?: number) {
        const id = card.id || uuidv4();
        const savePromise = this._saveCardToRepository(id, card);

        if (tabId === undefined || src === undefined) {
            return;
        }

        try {
            if (postMineAction == PostMineAction.showAnkiDialog) {
                this._showAnkiDialog(card, id, src, tabId);
            } else if (postMineAction == PostMineAction.updateLastCard) {
                await this._updateCard(card, src, tabId, noteId);
            } else if (postMineAction === PostMineAction.showUpdateCardDialog) {
                this._showUpdateCardDialog(card, src, tabId);
            } else if (postMineAction === PostMineAction.exportCard) {
                await this._exportCard(card, src, tabId);
            } else if (postMineAction === PostMineAction.none) {
                this._notifySaved(savePromise, card, src, tabId);
            }
        } catch (e) {
            this._notifyError(e, src, tabId);
            throw e;
        }
    }

    async publishBulk(card: CardModel, tabId?: number, src?: string) {
        const id = card.id || uuidv4();
        // (agloo) n.b. this could lead to out-of-order card saves if Anki is taking a while,
        // which matters to users if they plan on reviewing cards in save order. If we get reports of this,
        // consider putting a promise from here into a save queue.
        void this._saveCardToRepository(id, card);

        if (tabId === undefined || src === undefined) {
            return;
        }

        if (this.bulkExportCancelled) {
            return;
        }

        await this._exportCardBulk(card, src, tabId);
    }

    private _notifySaved(savePromise: Promise<any>, card: CardModel, src: string, tabId: number) {
        void savePromise.then((saved: boolean) => {
            if (saved) {
                const cardSavedCommand: ExtensionToVideoCommand<CardSavedMessage> = {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        ...card,
                        command: 'card-saved',
                        cardName: card.subtitle.text || humanReadableTime(card.mediaTimestamp),
                    },
                    src: src,
                };

                sendToTab(tabId, cardSavedCommand);
            }
        });
    }

    private async _exportCard(card: CardModel, src: string | undefined, tabId: number) {
        const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;
        const { result: cardName, diagnostics } = await exportCard(card, ankiSettings, 'default');

        const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'card-exported',
                cardName: `${cardName}`,
                diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
            },
            src,
        };

        sendToTab(tabId, cardExportedCommand);
    }

    private async _exportCardBulk(card: CardModel, src: string | undefined, tabId: number) {
        const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;

        let cardName: string = '';
        let diagnostics: Awaited<ReturnType<typeof exportCard>>['diagnostics'] = [];
        try {
            const exported = await exportCard(card, ankiSettings, 'default');
            cardName = String(exported.result);
            diagnostics = exported.diagnostics;
        } catch (e) {
            if (e instanceof DuplicateNoteError) {
                // This shouldn't be reachable right now, since we've allowed duplicate note exports.
                // It's left in because without it we'd halt a bulk export on the first duplicate we
                // find, and duplicates are very easy to encounter on shorter sentences.
                const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        ...card,
                        command: 'card-exported',
                        cardName: '',
                        isBulkExport: true,
                        skippedDuplicate: true,
                    },
                    src,
                };
                sendToTab(tabId, cardExportedCommand);
                return;
            }
            // If we're in the middle of a bulk export, a failure will hang the app.
            // Signal an error and keep going to avoid this.
            const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
                sender: 'asbplayer-extension-to-video',
                message: {
                    ...card,
                    command: 'card-exported',
                    cardName: '',
                    isBulkExport: true,
                    skippedDuplicate: false,
                    exportError: e instanceof Error ? e.message : 'Unknown error',
                    diagnostics: e instanceof CustomFieldTemplateError ? e.diagnostics : undefined,
                },
                src,
            };
            sendToTab(tabId, cardExportedCommand);
            return;
        }

        const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'card-exported',
                cardName: `${cardName}`,
                isBulkExport: true,
                diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
            },
            src,
        };

        sendToTab(tabId, cardExportedCommand);
        send(cardExportedCommand);
    }

    private async _updateCard(card: CardModel, src: string | undefined, tabId: number, noteId?: number) {
        const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;
        const { result: cardName, diagnostics } = await exportCard(
            card,
            ankiSettings,
            noteId === undefined ? 'updateLast' : 'updateSpecific',
            undefined,
            noteId
        );

        const cardUpdatedCommand: ExtensionToVideoCommand<CardUpdatedMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'card-updated',
                cardName: `${cardName}`,
                diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
            },
            src,
        };

        sendToTab(tabId, cardUpdatedCommand);
    }

    private _showAnkiDialog(card: CardModel, id: string, src: string | undefined, tabId: number) {
        const showAnkiUiCommand: ExtensionToVideoCommand<ShowAnkiUiMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                id,
                command: 'show-anki-ui',
                origin: 'mine',
            },
            src,
        };

        sendToTab(tabId, showAnkiUiCommand);
    }

    private _showUpdateCardDialog(card: CardModel, src: string | undefined, tabId: number) {
        const showCardSelectUiCommand: ExtensionToVideoCommand<ShowCardSelectUiMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'show-card-select-ui',
            },
            src,
        };

        sendToTab(tabId, showCardSelectUiCommand);
    }

    private async _saveCardToRepository(id: string, card: CardModel) {
        try {
            await this._copyHistoryRepository.save({
                ...card,
                id,
                timestamp: Date.now(),
            });
            return true;
        } catch (e) {
            asbError('copy-history', e);
            return false;
        }
    }

    private _notifyError(e: unknown, src: string | undefined, tabId: number) {
        const notifyErrorMessage: NotifyErrorMessage =
            e instanceof LocalizedError
                ? {
                      command: 'notify-error',
                      locKey: e.locKey,
                      locParams: e.locParams,
                  }
                : {
                      command: 'notify-error',
                      message: e instanceof Error ? e.message : typeof e === 'string' ? e : String(e),
                  };

        const notifyErrorCommand: ExtensionToVideoCommand<NotifyErrorMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: notifyErrorMessage,
            src,
        };
        sendToTab(tabId, notifyErrorCommand);
    }
}
