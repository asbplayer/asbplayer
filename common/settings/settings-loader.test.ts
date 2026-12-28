import { describe, expect, it, vi } from 'vitest';
import type { AsbplayerSettings } from '@project/common/settings/settings';
import { defaultSettings } from '@project/common/settings/settings-provider';
import { SettingsLoader } from '@project/common/settings/settings-loader';

/** Storage whose reads and writes finish when the test says so. */
class ControlledStorage {
    stored: AsbplayerSettings = defaultSettings;
    readonly reads: { finish: () => void; fail: (error: unknown) => void }[] = [];
    readonly writes: { finish: () => void; fail: (error: unknown) => void }[] = [];

    getAll() {
        return new Promise<AsbplayerSettings>((resolve, reject) => {
            // A read sees storage as it is when the read happens, which may be before later writes land
            const snapshot = this.stored;
            this.reads.push({ finish: () => resolve(snapshot), fail: reject });
        });
    }

    set(settings: Partial<AsbplayerSettings>) {
        return new Promise<void>((resolve, reject) => {
            this.writes.push({
                finish: () => {
                    this.stored = { ...this.stored, ...settings };
                    resolve();
                },
                fail: reject,
            });
        });
    }
}

const flush = () => new Promise((resolve) => setTimeout(resolve));

describe('SettingsLoader', () => {
    it('shows what it loads while nothing is being saved', async () => {
        const storage = new ControlledStorage();
        const onLoaded = vi.fn();
        const onError = vi.fn();
        const loader = new SettingsLoader(storage, onLoaded, onError);

        loader.load();
        storage.reads[0].finish();
        await flush();
        expect(onLoaded).toHaveBeenCalledWith(defaultSettings);
        expect(onError).not.toHaveBeenCalled();
    });

    it('waits for pending saves before loading', async () => {
        const storage = new ControlledStorage();
        const onLoaded = vi.fn();
        const loader = new SettingsLoader(storage, onLoaded, vi.fn());

        const saved = loader.save({ seekDuration: 7 });
        // Storage reporting the save back before it finishes
        loader.load();
        expect(storage.reads).toHaveLength(0);

        storage.writes[0].finish();
        await saved;
        expect(storage.reads).toHaveLength(1);
        storage.reads[0].finish();
        await flush();
        expect(onLoaded).toHaveBeenCalledTimes(1);
        expect(onLoaded.mock.calls[0][0].seekDuration).toBe(7);
    });

    it('loads again when a save starts while it reads, keeping the earlier value from being shown', async () => {
        const storage = new ControlledStorage();
        const onLoaded = vi.fn();
        const loader = new SettingsLoader(storage, onLoaded, vi.fn());

        loader.load();
        const saved = loader.save({ seekDuration: 7 });
        storage.reads[0].finish();
        await flush();
        expect(onLoaded).not.toHaveBeenCalled();

        storage.writes[0].finish();
        await saved;
        storage.reads[1].finish();
        await flush();
        expect(onLoaded).toHaveBeenCalledTimes(1);
        expect(onLoaded.mock.calls[0][0].seekDuration).toBe(7);
    });

    it('loads again when a save starts and finishes while it reads', async () => {
        const storage = new ControlledStorage();
        const onLoaded = vi.fn();
        const loader = new SettingsLoader(storage, onLoaded, vi.fn());

        loader.load();
        const saved = loader.save({ seekDuration: 7 });
        storage.writes[0].finish();
        await saved;
        storage.reads[0].finish();
        await flush();
        expect(onLoaded).not.toHaveBeenCalled();

        storage.reads[1].finish();
        await flush();
        expect(onLoaded.mock.calls[0][0].seekDuration).toBe(7);
    });

    it('ignores an older load that resolves after a newer load', async () => {
        const storage = new ControlledStorage();
        const onLoaded = vi.fn();
        const loader = new SettingsLoader(storage, onLoaded, vi.fn());

        loader.load();
        storage.stored = { ...defaultSettings, seekDuration: 9 };
        loader.load();

        storage.reads[1].finish();
        await flush();
        expect(onLoaded).toHaveBeenCalledTimes(1);
        expect(onLoaded.mock.calls[0][0].seekDuration).toBe(9);

        storage.reads[0].finish();
        await flush();
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it('reports load failures and flushes deferred loads after a failed save', async () => {
        const storage = new ControlledStorage();
        const onLoaded = vi.fn();
        const onError = vi.fn();
        const loader = new SettingsLoader(storage, onLoaded, onError);

        const loadError = new Error('read failed');
        loader.load();
        storage.reads[0].fail(loadError);
        await flush();
        expect(onError).toHaveBeenCalledWith(loadError);

        const saveError = new Error('write failed');
        const saved = loader.save({ seekDuration: 7 });
        loader.load();
        expect(storage.reads).toHaveLength(1);

        storage.writes[0].fail(saveError);
        await expect(saved).rejects.toThrow('write failed');
        expect(storage.reads).toHaveLength(2);
        storage.reads[1].finish();
        await flush();
        expect(onLoaded).toHaveBeenCalledWith(defaultSettings);
    });
});
