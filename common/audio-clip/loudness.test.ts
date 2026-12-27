import { describe, expect, it } from 'vitest';
import { integratedLoudness, loudnessGainDb } from '@project/common/audio-clip/loudness';

const sampleRate = 48000;
const sine = (amplitude: number, seconds: number, rate = sampleRate) =>
    Float32Array.from(
        { length: Math.round(seconds * rate) },
        (_, i) => amplitude * Math.sin((2 * Math.PI * 997 * i) / rate)
    );

describe('integratedLoudness', () => {
    // BS.1770 defines a full-scale 997Hz sine in one of the front channels as -3.01 LUFS
    it.each([44100, 48000])('measures the BS.1770 reference tone at %iHz', (rate) => {
        const tone = sine(1, 2, rate);
        expect(integratedLoudness([tone, new Float32Array(tone.length)], rate)).toBeCloseTo(-3.01, 1);
    });

    it('treats mono as loud as stereo with identical channels', () => {
        const tone = sine(0.1, 2);
        expect(integratedLoudness([tone], sampleRate)).toBeCloseTo(integratedLoudness([tone, tone], sampleRate), 5);
    });

    it('ignores pauses', () => {
        const tone = sine(0.1, 2);
        const withPause = Float32Array.from([...tone, ...new Float32Array(sampleRate * 4), ...tone]);
        expect(integratedLoudness([withPause], sampleRate)).toBeCloseTo(integratedLoudness([tone], sampleRate), 0);
    });
});

describe('loudnessGainDb', () => {
    it.each([
        { name: 'turns loud audio down', amplitude: 1, expected: -21 },
        { name: 'turns quiet audio up', amplitude: 0.05, expected: 5 },
        { name: 'leaves silent audio as it is', amplitude: 0, expected: 0 },
    ])('$name', ({ amplitude, expected }) => {
        expect(loudnessGainDb([sine(amplitude, 2)], sampleRate)).toBeCloseTo(expected, 1);
    });

    it('does not amplify peaks into clipping', () => {
        const samples = sine(0.01, 2);
        samples[1000] = 0.5;
        expect(loudnessGainDb([samples], sampleRate)).toBeCloseTo(-1 - 20 * Math.log10(0.5), 4);
    });

    it('handles clips shorter than a measurement block', () => {
        expect(loudnessGainDb([sine(0.1, 0.2)], sampleRate)).toBeCloseTo(-1, 0);
    });
});
