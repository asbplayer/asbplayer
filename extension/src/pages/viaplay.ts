import { genericSubtitleDisplayLabel } from '@project/common/util/subtitle-language';
import type { VideoDataSubtitleTrackDef } from '@project/common';

// Viaplay's player loads the programme it plays from Viaplay's public content API, where the product lists its
// subtitle files: https://content.viaplay.dk/pcdash-dk/serier/kaos/saeson-1/afsnit-1?partial=true
//
// On plans with ads, Viaplay's server splices the ads into the stream itself, and says so in the answer of its stream
// API (streamingSession.ssai). The video then plays ad breaks between the parts of the programme, while the subtitle
// files keep the programme's own time, so they would run ahead of the video by the ads played so far. The DASH
// manifest the player loads shows the split: the programme plays in the periods that carry its text tracks, the ads
// in the periods between. The server picks the ads anew for every manifest it serves, so only the manifest the
// player loaded tells where they are.

const hostnamePattern = /^(?:www\.)?viaplay\.([a-z]{2})$/;
const streamHostnamePattern = /^play\.viaplay\.[a-z]{2}$/;
const playerPathPattern = /^\/player\/[^/]+(\/[^?#]+?)\/?$/;
const sdhPattern = /_sdh[-_.]/i;
const isoDurationPattern =
    /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;
const vttTimestampPattern = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/;
const vttTimingPattern = /^(\S+)[ \t]+-->[ \t]+(\S+)(.*)$/;

/** The content API address of the programme on a player page such as /player/default/serier/kaos/saeson-1/afsnit-1. */
export const viaplayContentUrl = (hostname: string, pathname: string): string | undefined => {
    const market = hostnamePattern.exec(hostname)?.[1];
    const path = playerPathPattern.exec(pathname)?.[1];

    if (market === undefined || path === undefined) {
        return undefined;
    }

    return `https://content.viaplay.${market}/pcdash-${market}${path}?partial=true`;
};

const nonEmpty = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** "Kaos - Sæson 1 - Afsnit 1" for an episode, the title for a film. */
export const viaplayBasename = (response: any): string => {
    const content = response?._embedded?.['viaplay:product']?.content;
    const series = content?.series;
    const seriesTitle = nonEmpty(series?.title);

    if (seriesTitle !== undefined) {
        return [seriesTitle, nonEmpty(series?.season?.title), nonEmpty(series?.episodeTitle)]
            .filter((part) => part !== undefined)
            .join(' - ');
    }

    return nonEmpty(content?.title) ?? '';
};

export const viaplaySubtitleTracks = (response: any): VideoDataSubtitleTrackDef[] => {
    const subtitles = response?._embedded?.['viaplay:product']?.content?.language?.subtitles;

    if (!Array.isArray(subtitles)) {
        return [];
    }

    const rankedTracks: { sdh: boolean; track: VideoDataSubtitleTrackDef }[] = [];

    for (const subtitle of subtitles) {
        const language = nonEmpty(subtitle?.languageCode);
        const url = nonEmpty(subtitle?.href);

        if (language === undefined || url === undefined) {
            continue;
        }

        const sdh = sdhPattern.test(url);
        rankedTracks.push({
            sdh,
            track: {
                label: genericSubtitleDisplayLabel(sdh ? 'SDH' : undefined, language, ''),
                language,
                url,
                extension: 'vtt',
            },
        });
    }

    // asbplayer auto-selects the first track of a language, so plain subtitles come before SDH ones.
    // The sort is stable, so tracks of the same kind keep Viaplay's order.
    return rankedTracks.sort((a, b) => Number(a.sdh) - Number(b.sdh)).map(({ track }) => track);
};

/** The product guid of a content API response, which the stream API answers with too. */
export const viaplayProductGuid = (response: any): string | undefined =>
    nonEmpty(response?._embedded?.['viaplay:product']?.system?.guid);

export interface ViaplayStream {
    guid: string;
    // Whether the server spliced ads into the stream.
    ssai: boolean;
    // The manifest addresses the player may load, the first one unless its CDN fails.
    manifestUrls: string[];
}

/** Whether a request goes to Viaplay's stream API, which the player asks for the stream of a programme. */
export const isViaplayStreamRequest = (url: string): boolean => {
    try {
        const parsed = new URL(url);
        return streamHostnamePattern.test(parsed.hostname) && parsed.pathname.startsWith('/api/stream/');
    } catch {
        return false;
    }
};

export const viaplayStream = (response: any): ViaplayStream | undefined => {
    const guid = nonEmpty(response?.product?.system?.guid);
    const links = response?._links;
    const fallbacks: unknown[] = Array.isArray(links?.['viaplay:fallbackMedia']) ? links['viaplay:fallbackMedia'] : [];
    const manifestUrls = [links?.['viaplay:media'], ...fallbacks]
        .map((link: any) => nonEmpty(link?.href))
        .filter((url): url is string => url !== undefined);

    if (guid === undefined || manifestUrls.length === 0) {
        return undefined;
    }

    return { guid, ssai: response?.streamingSession?.ssai === true, manifestUrls };
};

/**
 * The address of a manifest without its query, which the player extends (with CMCD data, for one), or undefined
 * for an address that is no DASH manifest.
 */
export const viaplayManifestKey = (url: string): string | undefined => {
    try {
        const parsed = new URL(url);
        return parsed.pathname.endsWith('.mpd') ? `${parsed.origin}${parsed.pathname}` : undefined;
    } catch {
        return undefined;
    }
};

export interface ProgrammePart {
    // Where the part starts in the stream, in milliseconds.
    streamStart: number;
    // Where the part starts in the programme, in milliseconds.
    programmeStart: number;
}

/** The milliseconds of an ISO 8601 duration such as PT8M52.08S, as DASH writes them. */
export const isoDurationMs = (value: string | null): number | undefined => {
    const match = value === null ? null : isoDurationPattern.exec(value);

    if (match === null) {
        return undefined;
    }

    const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
    return Math.round((((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000);
};

const carriesText = (period: Element) =>
    [...period.getElementsByTagName('AdaptationSet')].some(
        (set) => set.getAttribute('contentType') === 'text' || set.getAttribute('mimeType')?.startsWith('text/')
    );

/** The parts of the programme in a DASH manifest, in stream order, or undefined if the manifest does not parse. */
export const viaplayProgrammeParts = (manifest: string): ProgrammePart[] | undefined => {
    const document = new DOMParser().parseFromString(manifest, 'application/xml');

    if (document.getElementsByTagName('parsererror').length > 0) {
        return undefined;
    }

    const periods = [...document.getElementsByTagName('Period')];
    const parts: ProgrammePart[] = [];
    let periodStart = 0;
    let programmeStart = 0;

    for (const [index, period] of periods.entries()) {
        // A period without a start follows the one before; a period without a duration lasts until the next.
        const start = isoDurationMs(period.getAttribute('start')) ?? periodStart;
        const nextStart = isoDurationMs(periods[index + 1]?.getAttribute('start') ?? null);
        const duration =
            isoDurationMs(period.getAttribute('duration')) ?? (nextStart === undefined ? 0 : nextStart - start);

        if (carriesText(period)) {
            parts.push({ streamStart: start, programmeStart });
            programmeStart += duration;
        }

        periodStart = start + duration;
    }

    return parts;
};

const vttTimeMs = (timestamp: string): number | undefined => {
    const match = vttTimestampPattern.exec(timestamp);

    if (match === null) {
        return undefined;
    }

    const [hours, minutes, seconds, milliseconds] = match.slice(1).map((part) => Number(part ?? 0));
    return ((hours * 60 + minutes) * 60 + seconds) * 1000 + milliseconds;
};

const vttTimestamp = (ms: number) => {
    const pad = (value: number, length = 2) => String(value).padStart(length, '0');
    const hours = Math.floor(ms / 3_600_000);
    const minutes = Math.floor(ms / 60_000) % 60;
    const seconds = Math.floor(ms / 1000) % 60;
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${pad(ms % 1000, 3)}`;
};

/** Moves the cues of a WebVTT file from the programme's time to the time of the stream the parts lie in. */
export const viaplayStreamVtt = (vtt: string, parts: ProgrammePart[]): string =>
    vtt
        .split(/\r?\n/)
        .map((line) => {
            const match = vttTimingPattern.exec(line);
            const start = match === null ? undefined : vttTimeMs(match[1]);
            const end = match === null ? undefined : vttTimeMs(match[2]);

            if (match === null || start === undefined || end === undefined) {
                return line;
            }

            // A cue moves with the part it starts in.
            let part = parts[0];

            for (const candidate of parts) {
                if (candidate.programmeStart <= start) {
                    part = candidate;
                }
            }

            const offset = part === undefined ? 0 : part.streamStart - part.programmeStart;
            return `${vttTimestamp(start + offset)} --> ${vttTimestamp(end + offset)}${match[3]}`;
        })
        .join('\n');

export const vttDataUrl = (vtt: string) => `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
