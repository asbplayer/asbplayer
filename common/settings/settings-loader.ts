import type { AsbplayerSettings } from '@project/common/settings/settings';
import type { SettingsProvider } from '@project/common/settings/settings-provider';

/**
 * Loads settings for a page that shows its changes before saving them. Storage reports saves back as updates, and a
 * load that reads storage before a change is saved brings back the earlier value. Loads therefore wait for pending
 * saves, and a load overtaken by a save is repeated, so that the last load always follows the last save.
 */
export class SettingsLoader {
    private readonly _settingsProvider: Pick<SettingsProvider, 'getAll' | 'set'>;
    private readonly _onLoaded: (settings: AsbplayerSettings) => void;
    private readonly _onError: (error: unknown) => void;
    private _pendingSaves = 0;
    private _startedSaves = 0;
    private _loadVersion = 0;
    private _loadAfterSaves = false;

    constructor(
        settingsProvider: Pick<SettingsProvider, 'getAll' | 'set'>,
        onLoaded: (settings: AsbplayerSettings) => void,
        onError: (error: unknown) => void
    ) {
        this._settingsProvider = settingsProvider;
        this._onLoaded = onLoaded;
        this._onError = onError;
    }

    load() {
        if (this._pendingSaves) {
            this._loadAfterSaves = true;
            return;
        }

        const loadVersion = ++this._loadVersion;
        const startedSaves = this._startedSaves;
        void this._settingsProvider
            .getAll()
            .then((settings) => {
                if (loadVersion !== this._loadVersion) return;
                if (this._startedSaves === startedSaves) this._onLoaded(settings);
                else this.load();
            })
            .catch(this._onError);
    }

    /** Saves a change that the page already shows. */
    async save(settings: Partial<AsbplayerSettings>) {
        ++this._pendingSaves;
        ++this._startedSaves;

        try {
            await this._settingsProvider.set(settings);
        } finally {
            --this._pendingSaves;

            if (!this._pendingSaves && this._loadAfterSaves) {
                this._loadAfterSaves = false;
                this.load();
            }
        }
    }
}
