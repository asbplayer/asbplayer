import type { RecordedAudioEncoding } from '@project/common';
import type { SettingsProvider } from '@project/common/settings';

/**
 * How recorded audio should be encoded before it's put on a card. The Anki dialog encodes audio itself when the card is
 * exported, so recordings meant for it are normally left as they are. They're only encoded up front when normalizing,
 * so that the dialog previews the normalized audio. Normalizing needs the audio to be re-encoded, so it always produces
 * an MP3.
 */
export const recordedAudioEncoding = async (
    settings: SettingsProvider,
    { forAnkiDialog }: { forAnkiDialog: boolean }
): Promise<RecordedAudioEncoding> => {
    const { preferMp3, normalizeAudio } = await settings.get(['preferMp3', 'normalizeAudio']);
    return {
        encodeAsMp3: normalizeAudio || (preferMp3 && !forAnkiDialog),
        normalizeAudio,
    };
};
