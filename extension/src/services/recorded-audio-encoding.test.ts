import { describe, expect, it } from 'vitest';
import type { SettingsProvider } from '@project/common/settings';
import { recordedAudioEncoding } from '@project/extension/src/services/recorded-audio-encoding';

describe('recordedAudioEncoding', () => {
    it.each([
        { preferMp3: true, normalize: false, forAnkiDialog: false, encodeAsMp3: true },
        { preferMp3: true, normalize: false, forAnkiDialog: true, encodeAsMp3: false },
        { preferMp3: false, normalize: false, forAnkiDialog: false, encodeAsMp3: false },
        { preferMp3: true, normalize: true, forAnkiDialog: true, encodeAsMp3: true },
        { preferMp3: false, normalize: true, forAnkiDialog: false, encodeAsMp3: true },
    ])(
        'encodeAsMp3=$encodeAsMp3 when preferMp3=$preferMp3, normalize=$normalize, forAnkiDialog=$forAnkiDialog',
        async ({ preferMp3, normalize, forAnkiDialog, encodeAsMp3 }) => {
            const settings = {
                get: async () => ({ preferMp3, normalizeAudio: normalize }),
            } as unknown as SettingsProvider;

            await expect(recordedAudioEncoding(settings, { forAnkiDialog })).resolves.toEqual({
                encodeAsMp3,
                normalizeAudio: normalize,
            });
        }
    );
});
