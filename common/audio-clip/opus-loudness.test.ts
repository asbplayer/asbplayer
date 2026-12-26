import { expect, it } from 'vitest';
import { addOpusOutputGain } from '@project/common/audio-clip/opus-loudness';

// First page of an Ogg Opus file written by FFmpeg
const oggPage = '4f67675300020000000000000000f8e495ed00000000418c0bd501134f707573486561640101380180bb0000000000';
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
const outputGain = (recording: Uint8Array) => {
    const header = new TextDecoder('latin1').decode(recording).indexOf('OpusHead');
    return new DataView(recording.buffer).getInt16(header + 16, true) / 256;
};

it('adds to the output gain', () => {
    const recording = fromHex(oggPage);
    addOpusOutputGain(recording, 20);
    addOpusOutputGain(recording, -26.5);
    expect(outputGain(recording)).toBe(-6.5);
});

it('limits the total gain of a recording that is normalized twice', () => {
    const recording = fromHex(oggPage);
    addOpusOutputGain(recording, 30);
    addOpusOutputGain(recording, 18);
    expect(outputGain(recording)).toBe(30);
});

it('writes a valid Ogg checksum', () => {
    const recording = fromHex(oggPage);
    addOpusOutputGain(recording, 0);
    expect(recording).toEqual(fromHex(oggPage));
});
