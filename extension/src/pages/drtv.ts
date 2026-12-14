import type { VideoDataSubtitleTrackDef } from '@project/common';
import { genericSubtitleDisplayLabel } from '@project/common/util/subtitle-language';

// DRTV's player asks DR's API for the streams of the programme it plays, by the programme's item id:
// https://api.drtv-platform.dr.dk/api/account/items/<item id>/videos?delivery=stream&...
// Each stream lists its subtitle files, plain WebVTT, by the kind of text they hold.
//
// The player's path, /drtv/se/<slug>_<number>, names the programme by number rather than by item id. DR's watch
// page links the two. The server renders that page into window.__data.cache.page, and the player fetches it from
// https://api.drtv-platform.dr.dk/api/page?path=/se/<slug>_<number>&... when it moves to another programme.

const apiHostname = 'api.drtv-platform.dr.dk';
const watchPathPattern = /^(?:\/drtv)?\/se\/(?:[^/]*_)?(\d+)\/?$/;
const videosPathPattern = /^\/api\/account\/items\/([^/]+)\/videos\/?$/;
const titleSuffixPattern = /\s+\|\s+DRTV\s*$/;

const subtitleLanguage = 'da'; // Every kind of DR subtitle is Danish text.

// DR's subtitle kinds. The player never offers Danish and combined subtitles together: a programme has either the
// one or the other, beside foreign-language subtitles, which only translate the lines spoken in another language.
// asbplayer auto-selects the first track of a language, so the complete tracks come before the
// foreign-language-only one, which DR lists first. That one is told apart by the name DR's player gives it.
const subtitleKinds: { kind: string; detail?: string }[] = [
    { kind: 'DanishLanguageSubtitles' },
    { kind: 'CombinedLanguageSubtitles' },
    { kind: 'ForeignLanguageSubtitles', detail: 'Fremmedsprogstekster' },
];

export interface DrtvWatchItem {
    // The number at the end of the watch path.
    number: string;
    // DR's id for the programme, which its videos API takes.
    itemId: string;
    // The programme's title, such as "Alle elsker Debbie: Mors store pige", or '' if the page has none.
    title: string;
}

/**
 * The programme number of a watch path: the browser's /drtv/se/alle-elsker-debbie_-mors-store-pige_489952,
 * or DR's own /se/alle-elsker-debbie_-mors-store-pige_489952.
 */
export const drtvProgrammeNumber = (path: string): string | undefined => watchPathPattern.exec(path)?.[1];

const apiPathname = (url: string): string | undefined => {
    try {
        const parsed = new URL(url);
        return parsed.hostname === apiHostname ? parsed.pathname : undefined;
    } catch {
        return undefined;
    }
};

/** The item id of a request to DR's videos API, or undefined for any other request. */
export const drtvVideosItemId = (url: string): string | undefined => {
    const pathname = apiPathname(url);
    return pathname === undefined ? undefined : videosPathPattern.exec(pathname)?.[1];
};

/** Whether a request goes to DR's page API, which the player asks for the programme it moves to. */
export const isDrtvPageRequest = (url: string) => apiPathname(url) === '/api/page';

/** The programme a watch page plays, or undefined for any other page. */
export const drtvWatchItem = (page: unknown): DrtvWatchItem | undefined => {
    if (typeof page !== 'object' || page === null) {
        return undefined;
    }

    const { path, entries } = page as { path?: unknown; entries?: unknown };
    const number = typeof path === 'string' ? drtvProgrammeNumber(path) : undefined;

    if (number === undefined || !Array.isArray(entries)) {
        return undefined;
    }

    for (const entry of entries) {
        const item = entry?.type === 'ItemEntry' ? entry.item : undefined;
        const itemId = item?.id;

        if (typeof itemId === 'string' && itemId !== '') {
            return { number, itemId, title: typeof item.title === 'string' ? item.title.trim() : '' };
        }
    }

    return undefined;
};

/** The programmes of the watch pages the server rendered into window.__data. */
export const drtvRenderedWatchItems = (data: unknown): DrtvWatchItem[] => {
    const pages = (data as { cache?: { page?: unknown } } | undefined)?.cache?.page;

    if (typeof pages !== 'object' || pages === null) {
        return [];
    }

    return Object.values(pages)
        .map(drtvWatchItem)
        .filter((item): item is DrtvWatchItem => item !== undefined);
};

export const drtvBasename = (documentTitle: string) => documentTitle.replace(titleSuffixPattern, '').trim();

export const drtvSubtitleTracks = (streams: unknown): VideoDataSubtitleTrackDef[] => {
    if (!Array.isArray(streams)) {
        return [];
    }

    const rankedTracks: { rank: number; track: VideoDataSubtitleTrackDef }[] = [];
    const seen = new Set<string>();

    for (const stream of streams) {
        const subtitles = stream?.subtitles;

        if (!Array.isArray(subtitles)) {
            continue;
        }

        for (const subtitle of subtitles) {
            const url = subtitle?.link;
            const kind = subtitle?.language;

            if (
                typeof url !== 'string' ||
                typeof kind !== 'string' ||
                subtitle?.isHardSubs === true ||
                !/vtt/i.test(String(subtitle?.format)) ||
                seen.has(url)
            ) {
                continue;
            }

            seen.add(url);
            // An unknown kind is told apart by DR's name for it, and goes last.
            const index = subtitleKinds.findIndex((known) => known.kind === kind);
            const detail = index === -1 ? kind : subtitleKinds[index].detail;
            rankedTracks.push({
                rank: index === -1 ? subtitleKinds.length : index,
                track: {
                    label: genericSubtitleDisplayLabel(detail, subtitleLanguage, kind),
                    language: subtitleLanguage,
                    url,
                    extension: 'vtt',
                },
            });
        }
    }

    // The sort is stable, so tracks of the same kind keep DR's order.
    return rankedTracks.sort((a, b) => a.rank - b.rank).map(({ track }) => track);
};
