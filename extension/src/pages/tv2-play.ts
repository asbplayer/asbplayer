// TV 2 Play (play.tv2.dk) streams DASH. Its subtitles are a text adaptation set of fragmented MP4 segments
// (codec "stpp"), each holding a small TTML document for a few seconds of the programme. asbplayer reads whole
// subtitle files, so these helpers take the TTML out of each segment and join the cues into one WebVTT file.

export interface Tv2PlayStream {
    guid: string;
    manifestUrl: string;
    basename: string;
}

export interface Tv2PlayCue {
    start: number;
    end: number;
    text: string;
}

const playerPathPattern = /^\/afspil\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
const clockTimePattern = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/;
const offsetTimePattern = /^(\d+(?:\.\d+)?)(h|m|s|ms)$/;
const offsetUnitMs: { [unit: string]: number } = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 };
// Cues split at a segment boundary end and start within this many milliseconds of each other.
const splitCueToleranceMs = 1;

export const isTv2PlayApiUrl = (url: string) => {
    try {
        return new URL(url).hostname === 'play.tv2api.dk';
    } catch {
        return false;
    }
};

/** The episode guid of a player path such as /afspil/40730c41-100e-4943-a302-14f129d864f6. */
export const tv2PlayGuid = (pathname: string): string | undefined => playerPathPattern.exec(pathname)?.[1];

/** Reads the DASH manifest and title from the player's play_web_Playback response. */
export const tv2PlayStream = (value: any): Tv2PlayStream | undefined => {
    const streams = value?.data?.media?.streams;
    const entity = value?.data?.entity;

    if (!Array.isArray(streams) || typeof entity?.guid !== 'string') {
        return undefined;
    }

    const dash = streams.find(
        (stream: any) => typeof stream?.url === 'string' && String(stream.format).startsWith('DASH')
    );

    if (dash === undefined) {
        return undefined;
    }

    const title = [entity.presentationTitle, entity.title].find(
        (candidate): candidate is string => typeof candidate === 'string' && candidate.trim() !== ''
    );
    return { guid: entity.guid, manifestUrl: dash.url, basename: title?.trim() ?? '' };
};

/** The payloads of the top-level mdat boxes of an ISO BMFF (MP4) segment. */
export const mdatPayloads = (bytes: Uint8Array): Uint8Array[] => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const payloads: Uint8Array[] = [];
    let offset = 0;

    while (offset + 8 <= bytes.byteLength) {
        let size = view.getUint32(offset);
        let headerSize = 8;

        if (size === 1) {
            if (offset + 16 > bytes.byteLength) {
                break;
            }

            size = Number(view.getBigUint64(offset + 8));
            headerSize = 16;
        } else if (size === 0) {
            size = bytes.byteLength - offset;
        }

        if (size < headerSize || offset + size > bytes.byteLength) {
            break;
        }

        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));

        if (type === 'mdat') {
            payloads.push(bytes.subarray(offset + headerSize, offset + size));
        }

        offset += size;
    }

    return payloads;
};

/** A TTML clock time (00:01:55.200) or offset time (115.2s, 1500ms) in milliseconds. */
export const ttmlTimeMs = (value: string | null): number | undefined => {
    if (value === null) {
        return undefined;
    }

    const clock = clockTimePattern.exec(value.trim());

    if (clock !== null) {
        return Math.round((Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000);
    }

    const offset = offsetTimePattern.exec(value.trim());
    return offset === null ? undefined : Math.round(Number(offset[1]) * offsetUnitMs[offset[2]]);
};

const ttmlText = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
        return (node.nodeValue ?? '').replace(/\s+/g, ' ');
    }

    if (node.nodeType === Node.ELEMENT_NODE && (node as Element).localName === 'br') {
        return '\n';
    }

    return Array.from(node.childNodes).map(ttmlText).join('');
};

/** The cues of one TTML document. */
export const ttmlCues = (ttml: string): Tv2PlayCue[] => {
    const document = new DOMParser().parseFromString(ttml, 'application/xml');

    if (document.getElementsByTagName('parsererror').length > 0) {
        return [];
    }

    const cues: Tv2PlayCue[] = [];

    for (const paragraph of Array.from(document.getElementsByTagNameNS('*', 'p'))) {
        const start = ttmlTimeMs(paragraph.getAttribute('begin'));
        const duration = ttmlTimeMs(paragraph.getAttribute('dur'));
        const end =
            ttmlTimeMs(paragraph.getAttribute('end')) ??
            (start !== undefined && duration !== undefined ? start + duration : undefined);
        const text = ttmlText(paragraph)
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line !== '')
            .join('\n');

        if (start !== undefined && end !== undefined && end > start && text !== '') {
            cues.push({ start, end, text });
        }
    }

    return cues;
};

/**
 * Joins the pieces of cues that were cut at segment boundaries: a cue continues when the same text starts where it
 * ended. Repeated copies of a cue are dropped.
 */
export const mergeSplitCues = (cues: Tv2PlayCue[]): Tv2PlayCue[] => {
    const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: Tv2PlayCue[] = [];
    const lastByText = new Map<string, Tv2PlayCue>();

    for (const cue of sorted) {
        const last = lastByText.get(cue.text);

        if (last !== undefined && cue.start <= last.end + splitCueToleranceMs) {
            last.end = Math.max(last.end, cue.end);
            continue;
        }

        const copy = { ...cue };
        merged.push(copy);
        lastByText.set(cue.text, copy);
    }

    return merged;
};

const vttTimestamp = (ms: number) => {
    const pad = (value: number, length: number) => String(value).padStart(length, '0');
    const hours = Math.floor(ms / 3_600_000);
    const minutes = Math.floor(ms / 60_000) % 60;
    const seconds = Math.floor(ms / 1000) % 60;
    return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(ms % 1000, 3)}`;
};

const escapeVttText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const cuesToVtt = (cues: Tv2PlayCue[]): string =>
    [
        'WEBVTT',
        ...cues.map((cue) => `${vttTimestamp(cue.start)} --> ${vttTimestamp(cue.end)}\n${escapeVttText(cue.text)}`),
    ].join('\n\n') + '\n';

/** One WebVTT file from the segments of an stpp subtitle track, or undefined when they hold no cues. */
export const stppSegmentsToVtt = (segments: Uint8Array[]): string | undefined => {
    const decoder = new TextDecoder('utf-8');
    const cues = segments.flatMap((segment) =>
        mdatPayloads(segment).flatMap((payload) => ttmlCues(decoder.decode(payload)))
    );
    return cues.length === 0 ? undefined : cuesToVtt(mergeSplitCues(cues));
};

export const vttDataUrl = (vtt: string) => `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;

/** Fetches every segment, a few at a time, in order. Rejects when one of them can't be fetched. */
export const fetchSegments = async (
    urls: string[],
    fetcher: (url: string) => Promise<Response>,
    concurrency: number = 8
): Promise<Uint8Array[]> => {
    const segments: Uint8Array[] = new Array(urls.length);
    let next = 0;

    const worker = async () => {
        while (next < urls.length) {
            const index = next++;
            const response = await fetcher(urls[index]);

            if (!response.ok) {
                throw new Error(`Subtitle segment returned status ${response.status}: ${urls[index]}`);
            }

            segments[index] = new Uint8Array(await response.arrayBuffer());
        }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
    return segments;
};
