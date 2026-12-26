import { describe, expect, it } from 'vitest';
import { integratedLoudness, normalizeLoudness } from '@project/common/audio-clip/loudness';
import type { SerializableAudioBuffer } from '@project/common/audio-clip/mp3-encoder';

const sine = (amplitude: number, seconds: number, sampleRate = 48000) =>
    Float32Array.from(
        { length: Math.round(seconds * sampleRate) },
        (_, i) => amplitude * Math.sin((2 * Math.PI * 997 * i) / sampleRate)
    );

const audioBuffer = (channels: Float32Array[], sampleRate = 48000): SerializableAudioBuffer => ({
    channels,
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
});

const stereo = (samples: Float32Array, sampleRate?: number) => audioBuffer([samples, samples], sampleRate);

const concat = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((part) => [...part]));

const peakOf = ({ channels }: SerializableAudioBuffer) =>
    channels.flatMap((samples) => [...samples]).reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);

describe('integratedLoudness', () => {
    // BS.1770 defines a full-scale 997Hz sine in one of the front channels as -3.01 LUFS
    it.each([44100, 48000, 96000])('measures the BS.1770 reference tone at %iHz', (sampleRate) => {
        const tone = sine(1, 2, sampleRate);
        const silence = new Float32Array(tone.length);
        expect(integratedLoudness(audioBuffer([tone, silence], sampleRate))).toBeCloseTo(-3.01, 1);
    });

    it('treats mono as loud as stereo with identical channels', () => {
        const tone = sine(0.1, 2);
        expect(integratedLoudness(audioBuffer([tone]))).toBeCloseTo(integratedLoudness(stereo(tone)), 5);
    });

    it('ignores pauses', () => {
        const tone = sine(0.1, 2);
        const withPause = concat(tone, new Float32Array(48000 * 4), tone);
        expect(integratedLoudness(stereo(withPause))).toBeCloseTo(integratedLoudness(stereo(tone)), 0);
    });

    it('measures clips shorter than a gating block', () => {
        expect(integratedLoudness(stereo(sine(0.1, 0.2)))).toBeCloseTo(-20, 0);
    });

    it.each([
        { name: 'silent', samples: new Float32Array(48000) },
        { name: 'empty', samples: new Float32Array(0) },
    ])('is -Infinity for $name audio', ({ samples }) => {
        expect(integratedLoudness(stereo(samples))).toBe(-Infinity);
    });
});

describe('normalizeLoudness', () => {
    it.each([
        { name: 'loud', amplitude: 1 },
        { name: 'quiet', amplitude: 0.01 },
    ])('brings $name audio to the target loudness', ({ amplitude }) => {
        expect(integratedLoudness(normalizeLoudness(stereo(sine(amplitude, 2))))).toBeCloseTo(-18, 1);
    });

    it('keeps the balance between channels', () => {
        const { channels } = normalizeLoudness(audioBuffer([sine(0.02, 2), sine(0.01, 2)]));
        expect(channels[0][12] / channels[1][12]).toBeCloseTo(2, 4);
    });

    it('does not amplify peaks into clipping', () => {
        const samples = sine(0.01, 2);
        samples[1000] = 0.5;
        const normalized = normalizeLoudness(stereo(samples));

        expect(peakOf(normalized)).toBeCloseTo(10 ** (-1 / 20), 4);
        expect(integratedLoudness(normalized)).toBeLessThan(-18);
    });

    it('limits how much near-silent audio is amplified', () => {
        const samples = sine(0.0005, 2);
        const buffer = stereo(samples);
        expect(peakOf(normalizeLoudness(buffer)) / peakOf(buffer)).toBeCloseTo(10 ** (30 / 20), 2);
    });

    it('leaves silent audio as it is', () => {
        const silence = stereo(new Float32Array(48000));
        expect(normalizeLoudness(silence)).toBe(silence);
    });
});
