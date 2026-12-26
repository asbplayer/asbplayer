import { asbError } from '@project/common/util/log';
import { loudnessGainDb } from '@project/common/audio-clip/loudness';

// Keeps near-silence from being amplified into noise, also when a recording is normalized more than once
const maxOutputGainDb = 30;
const outputGainOffset = 16;
const oggChecksumOffset = 22;

const oggChecksum = (page: Uint8Array) => {
    let checksum = 0;

    for (const byte of page) {
        checksum ^= byte << 24;

        for (let i = 0; i < 8; ++i) {
            checksum = checksum & 0x80000000 ? (checksum << 1) ^ 0x04c11db7 : checksum << 1;
        }
    }

    return checksum >>> 0;
};

/**
 * Adds to the output gain in the header of an Opus recording, which players apply when decoding. The audio itself is
 * unchanged. See https://datatracker.ietf.org/doc/html/rfc7845#section-5.1
 */
export const addOpusOutputGain = (recording: Uint8Array, gainDb: number) => {
    const view = new DataView(recording.buffer, recording.byteOffset, recording.byteLength);
    const text = new TextDecoder('latin1').decode(recording.subarray(0, 4096));
    const header = text.indexOf('OpusHead');

    if (header === -1) {
        throw new Error('Not an Opus recording');
    }

    const gainOffset = header + outputGainOffset;
    const outputGain = view.getInt16(gainOffset, true) + Math.round(gainDb * 256);
    view.setInt16(gainOffset, Math.min(outputGain, maxOutputGainDb * 256), true);

    if (text.startsWith('OggS')) {
        // The header has the first Ogg page to itself, and players reject pages with the wrong checksum
        const segmentTableEnd = 27 + recording[26];
        const pageEnd = recording.subarray(27, segmentTableEnd).reduce((end, size) => end + size, segmentTableEnd);
        view.setUint32(oggChecksumOffset, 0, true);
        view.setUint32(oggChecksumOffset, oggChecksum(recording.subarray(0, pageEnd)), true);
    }
};

/** Brings an Opus recording (WebM or Ogg) to a common loudness without re-encoding it. */
export const normalizeOpusLoudness = async (blob: Blob): Promise<Blob> => {
    try {
        const recording = new Uint8Array(await blob.arrayBuffer());
        const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(recording.slice().buffer);
        const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
        addOpusOutputGain(recording, loudnessGainDb(channels, audio.sampleRate));
        return new Blob([recording], { type: blob.type });
    } catch (error) {
        // A recording at its original volume is better than none
        asbError('recording/encoding', error);
        return blob;
    }
};
