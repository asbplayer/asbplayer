import type { SerializableAudioBuffer } from '@project/common/audio-clip/mp3-encoder';

// Loudness measurement follows ITU-R BS.1770-4, which is what EBU R 128 and streaming services use.
// https://www.itu.int/rec/R-REC-BS.1770
const absoluteGateLufs = -70;
const relativeGateLu = -10;
const stepSeconds = 0.1;
const stepsPerBlock = 4; // 400ms blocks overlapping by 75%

// Same reference as ReplayGain 2.0. Leaves enough headroom for most dialogue to reach it without clipping.
const targetLufs = -18;
const maxPeak = dbToAmplitude(-1); // Margin for the overshoot introduced by lossy encoding
const maxGain = dbToAmplitude(30); // Keeps near-silent clips from being turned into loud noise

interface Biquad {
    readonly b: readonly [number, number, number];
    readonly a: readonly [number, number];
}

function dbToAmplitude(db: number) {
    return 10 ** (db / 20);
}

const powerToLufs = (power: number) => -0.691 + 10 * Math.log10(power);
const lufsToPower = (lufs: number) => 10 ** ((lufs + 0.691) / 10);
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

// BS.1770 only lists coefficients for 48kHz. These are the analog prototypes behind them, so that they can be
// derived for any sample rate.
const kWeightingFilters = (sampleRate: number): [Biquad, Biquad] => {
    const shelfQ = 0.7071752369554196;
    const shelfK = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
    const shelfVh = dbToAmplitude(3.999843853973347);
    const shelfVb = shelfVh ** 0.4996667741545416;
    const shelfA0 = 1 + shelfK / shelfQ + shelfK ** 2;

    const highPassQ = 0.5003270373238773;
    const highPassK = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
    const highPassA0 = 1 + highPassK / highPassQ + highPassK ** 2;

    return [
        {
            b: [
                (shelfVh + (shelfVb * shelfK) / shelfQ + shelfK ** 2) / shelfA0,
                (2 * (shelfK ** 2 - shelfVh)) / shelfA0,
                (shelfVh - (shelfVb * shelfK) / shelfQ + shelfK ** 2) / shelfA0,
            ],
            a: [(2 * (shelfK ** 2 - 1)) / shelfA0, (1 - shelfK / shelfQ + shelfK ** 2) / shelfA0],
        },
        {
            b: [1, -2, 1],
            a: [(2 * (highPassK ** 2 - 1)) / highPassA0, (1 - highPassK / highPassQ + highPassK ** 2) / highPassA0],
        },
    ];
};

const applyFilter = (samples: ArrayLike<number>, { b, a }: Biquad) => {
    const output = new Float64Array(samples.length);
    let z1 = 0;
    let z2 = 0;

    for (let i = 0; i < samples.length; ++i) {
        const x = samples[i];
        const y = b[0] * x + z1;
        z1 = b[1] * x - a[0] * y + z2;
        z2 = b[2] * x - a[1] * y;
        output[i] = y;
    }

    return output;
};

const blockPowers = ({ channels, length, sampleRate }: SerializableAudioBuffer) => {
    const [shelf, highPass] = kWeightingFilters(sampleRate);
    const weighted = channels.map((samples) => applyFilter(applyFilter(samples, shelf), highPass));
    // Mono is played through both speakers, so it's as loud as stereo with two identical channels.
    const channelWeight = channels.length === 1 ? 2 : 1;
    const power = (start: number, end: number) => {
        let sum = 0;

        for (const samples of weighted) {
            for (let i = start; i < end; ++i) {
                sum += samples[i] ** 2;
            }
        }

        return (channelWeight * sum) / (end - start);
    };

    const stepLength = Math.round(sampleRate * stepSeconds);
    const stepCount = Math.floor(length / stepLength);

    if (stepCount < stepsPerBlock) {
        return length === 0 ? [] : [power(0, length)];
    }

    const stepPowers = Array.from({ length: stepCount }, (_, i) => power(i * stepLength, (i + 1) * stepLength));
    return Array.from({ length: stepCount - stepsPerBlock + 1 }, (_, i) =>
        average(stepPowers.slice(i, i + stepsPerBlock))
    );
};

/** Integrated loudness in LUFS, or -Infinity when the audio is silent. */
export const integratedLoudness = (audioBuffer: SerializableAudioBuffer) => {
    const audible = blockPowers(audioBuffer).filter((power) => power > lufsToPower(absoluteGateLufs));

    if (audible.length === 0) {
        return -Infinity;
    }

    // Pauses between lines shouldn't make the speech seem quieter than it is
    const relativeGate = lufsToPower(powerToLufs(average(audible)) + relativeGateLu);
    return powerToLufs(average(audible.filter((power) => power > relativeGate)));
};

/**
 * Scales the audio to a common loudness. The same gain is applied to the whole clip, so its dynamics are unchanged. A
 * clip with peaks too high to reach the common loudness without clipping is left quieter instead.
 */
export const normalizeLoudness = (audioBuffer: SerializableAudioBuffer): SerializableAudioBuffer => {
    const loudness = integratedLoudness(audioBuffer);

    if (loudness === -Infinity) {
        return audioBuffer;
    }

    let peak = 0;

    for (const samples of audioBuffer.channels) {
        for (const sample of samples) {
            peak = Math.max(peak, Math.abs(sample));
        }
    }

    const gain = Math.min(dbToAmplitude(targetLufs - loudness), maxPeak / peak, maxGain);
    return { ...audioBuffer, channels: audioBuffer.channels.map((samples) => samples.map((s) => s * gain)) };
};
