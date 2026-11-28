import type { TranscodedAudioPayload, TranscodedAudioState } from '@project/common';
import { readEbmlElement, readEbmlVarInt } from '@project/common/media-probe/ebml';
import type { EbmlElement } from '@project/common/media-probe/ebml';
import ByteReader from '@project/common/media-probe/byte-reader';
import {
    finalizeWebmAudio,
    readWebmAudioDuration,
    webmElementId,
    webmDefaultTimestampScaleNs,
    nanosecondsPerMillisecond,
} from '@project/common/audio-transcode/webm-audio';

const snapshotReadWindowBytes = 256;
const relativeBlockTimestampBytes = 2;
const blockFlagsBytes = 1;
const blockHeaderBytesAfterTrack = relativeBlockTimestampBytes + blockFlagsBytes;
const millisecondsPerSecond = 1000;

/** Snapshot the single-track WebM our muxer produces, excluding an unfinished cluster. */
export const snapshotWebmAudio = async (audio: Blob): Promise<{ blob: Blob; durationMs: number } | undefined> => {
    // Only timestamps and element headers are needed; avoid prefetching encoded packet payloads.
    const reader = new ByteReader(audio, { windowSize: snapshotReadWindowBytes });
    let offset = 0,
        limit = audio.size,
        scale = webmDefaultTimestampScaleNs,
        codecDelay = 0;
    let headerEnd = 0,
        snapshotEnd = 0,
        lastCluster: EbmlElement | undefined;
    // Master elements needed for timestamps; skip encoded packet payloads and other metadata.
    const masters = new Set<number>([webmElementId.info, webmElementId.tracks, webmElementId.trackEntry]);
    const metadata = async (start: number, end: number): Promise<void> => {
        while (start < end) {
            const child = await readEbmlElement(reader, start, end);
            if (child === undefined) throw new Error('Invalid WebM snapshot metadata');

            if (masters.has(child.id)) {
                await metadata(child.dataOffset, child.end);
            } else if (child.id === webmElementId.timestampScale) {
                scale = (await reader.unsignedInt(child.dataOffset, child.end - child.dataOffset))!;
            } else if (child.id === webmElementId.codecDelay) {
                codecDelay = (await reader.unsignedInt(child.dataOffset, child.end - child.dataOffset))!;
            }
            start = child.end;
        }
    };
    while (offset < limit) {
        const entry = await readEbmlElement(reader, offset, limit);
        if (entry === undefined) break;
        if (entry.id === webmElementId.segment) {
            offset = entry.dataOffset;
            limit = entry.end;
            continue;
        }
        if (entry.id === webmElementId.cluster) {
            // FFmpeg writes finite-sized clusters. An unknown-sized cluster cannot be sealed yet.
            if (entry.unknown) break;
            if (headerEnd === 0) headerEnd = offset;
            lastCluster = entry;
            snapshotEnd = entry.end;
        } else if (masters.has(entry.id)) {
            await metadata(entry.dataOffset, entry.end);
        }
        offset = entry.end;
    }
    if (lastCluster === undefined) return;
    let timestamp = 0,
        lastBlock = -Infinity;
    const blocks = async (start: number, end: number): Promise<void> => {
        while (start < end) {
            const child = await readEbmlElement(reader, start, end);
            if (child === undefined) throw new Error('Invalid WebM snapshot cluster');

            if (child.id === webmElementId.clusterTimestamp) {
                timestamp = (await reader.unsignedInt(child.dataOffset, child.end - child.dataOffset))!;
            } else if (child.id === webmElementId.blockGroup) {
                await blocks(child.dataOffset, child.end);
            } else if (child.id === webmElementId.simpleBlock || child.id === webmElementId.block) {
                const track = await readEbmlVarInt(reader, child.dataOffset);
                if (track === undefined || child.dataOffset + track.length + blockHeaderBytesAfterTrack > child.end) {
                    throw new Error('Invalid WebM snapshot block');
                }
                const bytes = (await reader.bytes(child.dataOffset + track.length, relativeBlockTimestampBytes))!;
                lastBlock = Math.max(
                    lastBlock,
                    new DataView(bytes.buffer, bytes.byteOffset, relativeBlockTimestampBytes).getInt16(0)
                );
            }
            start = child.end;
        }
    };
    await blocks(lastCluster.dataOffset, lastCluster.end);
    // Stop at the start of the last complete packet: conservatively leave one Opus frame unused.
    const durationMs = ((timestamp + lastBlock) * scale - codecDelay) / nanosecondsPerMillisecond;
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;
    const blob = await finalizeWebmAudio(
        [audio.slice(0, headerEnd, audio.type), audio.slice(headerEnd, snapshotEnd, audio.type)],
        durationMs / millisecondsPerSecond
    );
    return { blob, durationMs };
};

/** Capture one audio boundary for the history card and dialog created by a mining action. */
export const snapshotMiningAudio = async ({
    audio,
    required,
    complete,
}: TranscodedAudioState): Promise<{ audio?: Blob; durationMs: number }> => {
    if (!required) return { durationMs: 0 };
    if (audio !== undefined && complete) {
        return { audio, durationMs: (await readWebmAudioDuration(audio)) * millisecondsPerSecond };
    }
    const snapshot = audio === undefined ? undefined : await snapshotWebmAudio(audio);
    if (snapshot === undefined) return { durationMs: 0 };
    return { audio: snapshot.blob, durationMs: snapshot.durationMs };
};

/** Wait for a converted prefix while conversion is active; otherwise allow text-only mining. */
export const canMineWithAudio = async (source: TranscodedAudioPayload, subtitleEndMs: number): Promise<boolean> => {
    if (!source.required) return true;
    switch (source.state) {
        case 'ready':
            return true;
        case 'idle':
        case 'failed':
            return true; // Keep the required marker on the card: text-only mining must not record the original track.
        case 'pending':
            return false;
        case 'transcoding': {
            if (source.audio === undefined) return false;
            const snapshot = await snapshotWebmAudio(source.audio);
            return snapshot !== undefined && snapshot.durationMs >= subtitleEndMs + millisecondsPerSecond; // Leave a second after the subtitle before freezing its mining source.
        }
    }
};
