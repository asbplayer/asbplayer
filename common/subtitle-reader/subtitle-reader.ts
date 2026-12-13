import { parse as parseAss } from 'ass-compiler';
import type { ParsedASS } from 'ass-compiler';
import type { SubtitleSourceCue } from '@project/common/subtitle-reader/subtitle-stream';
import SrtParser from '@qgustavor/srt-parser';
import { subtitlesToSrt } from '@project/common/subtitle-reader/subtitles-to-srt';
import { strToU8, zipSync } from 'fflate';
import sanitize from 'sanitize-filename';
import { removeSubtitleHtml } from '@project/common/util';
import { WebVTT } from 'videojs-vtt.js';
import { XMLParser } from 'fast-xml-parser';
import type { LoadableSubtitleTrack, SubtitleTextImage, Token, Tokenization } from '@project/common';
import { AssSigns, SubtitleHtml } from '@project/common/model';
import { ffmpegSubtitleFormats } from '@project/ffmpeg/protocol';
import DOMPurify from 'dompurify';

/**
 * Subtitle files are untrusted input. Keep this list deliberately small: subtitle
 * markup is for presentation only and must not be able to navigate, fetch, or run
 * code. In particular, do not add `style` or URL-bearing attributes here.
 */
export const sanitizeSubtitleHtml = (html: string) =>
    DOMPurify.sanitize(html, {
        ALLOWED_TAGS: ['b', 'strong', 'i', 'em', 'u', 's', 'del', 'br', 'ruby', 'rt', 'rp', 'span'],
        ALLOWED_ATTR: [],
        ALLOW_DATA_ATTR: false,
        ALLOW_ARIA_ATTR: false,
    });

// The final sanitization pass is still needed after entity decoding.
const removeSubtitleHtmlSafely = (html: string) => removeSubtitleHtml(sanitizeSubtitleHtml(html));

// https://www.w3.org/TR/webvtt1/#webvtt-timestamp: optional hours, minutes/seconds 00–59, three fractional digits.
const vttTimestampValue = String.raw`(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}`;
const vttTimestampTagRegex = new RegExp(
    `(?:<|&lt;|&#0*60;|&#x0*3c;)${vttTimestampValue}(?:>|&gt;|&#0*62;|&#x0*3e;)`,
    'gi'
);
const vttClassRegex = /<(\/)?c(\.[^>]*)?>/g;

// Matches text containing at least one meaningful character: anything that is
// not whitespace, a control character, or a default-ignorable code point (which
// includes the bidi marks LRM/RLM). Subtitle events without any such character
// are dropped so invisible leftovers do not render as blank lines. See issue #669.
const nonContentCharacterClass = String.raw`\s\p{Cc}\p{Default_Ignorable_Code_Point}`;
const hasTextContentRegex = new RegExp(`[^${nonContentCharacterClass}]`, 'u');
const nonContentAtEdgesRegex = new RegExp(`^[${nonContentCharacterClass}]+|[${nonContentCharacterClass}]+$`, 'gu');

// Common ASS-style override tags are sometimes embedded in SRT files. Hide blocks
// containing only alignment, italic, underline, strikeout, and bold tags, while
// preserving other brace-delimited text to avoid false positives. See issue #471.
const assOverrideTagRegex = /\{(?:\\(?:an[1-9]|[ius][01]|b(?:[01]|[1-9]00)))+\}/g;

const srtCueSeparatorRegex = /\r?\n[ \t]*\r?\n/;
const assLineBreakRegex = /\r\n|\r|\n/;
const pngDataUrlRegex = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
const maximumBitmapRecordLength = 32 * 1024 * 1024;
const maximumBitmapDimension = 8192;
const isValidBitmapDimension = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= maximumBitmapDimension;
const assNewLineRegex = RegExp(/\\[nN]/, 'ig');

type AssDialogue = ParsedASS['events']['dialogue'][number];
type AssTag = AssDialogue['Text']['parsed'][number]['tags'][number];

const assSpokenOrSungStyleRegex = /\b(?:dialogue|speech|karaoke|lyrics)\b|^(?:op|ed)(?:$|[- _])/i;
const assSignStyleRegex =
    /(?:^|[^a-z0-9])(?:signs?|typesets?|typesetting|on[-_ ]?screen|screen[-_ ]text)(?:$|[^a-z0-9])/i;
const assSignActorRegex = /^signs?$/i;
// How ass-compiler splits text into override blocks. It reads the text before a block's first backslash, which is a
// comment such as `{TL note}`, as if it were a tag.
const assOverrideBlockRegex = /{([^{}]*?)}/;
const assFontSizeRegex = /^\d+(?:\.\d+)?$/;

const isAssPositioned = ({ pos, move }: AssTag) => pos?.length === 2 || move?.length === 4 || move?.length === 6;
const hasAssFontSize = ({ fs }: AssTag) => fs !== undefined && assFontSizeRegex.test(fs) && Number(fs) > 0;
const hasAssFont = ({ fn }: AssTag) => Boolean(fn?.trim());
const hasAssRotation = ({ fr, frz }: AssTag) =>
    [fr, frz].some((angle) => angle !== undefined && Number.isFinite(angle) && angle % 360 !== 0);

/**
 * Whether a cue is placed with \pos or \move and has text whose override block sets a font size together with a font
 * or a rotation. Dialogue may be positioned, colored or scaled, but rarely combines these overrides.
 */
const isTypesetAssText = ({ raw, parsed }: AssDialogue['Text']) => {
    const blocks = raw.split(assOverrideBlockRegex).filter((_, index) => index % 2);
    const segments = parsed.slice(parsed.length - blocks.length).map((segment, index) => ({
        text: segment.text,
        tags: blocks[index].startsWith('\\') ? segment.tags : segment.tags.slice(1), // Skips a comment's tag
    }));
    if (!segments.some(({ tags }) => tags.some(isAssPositioned))) return false;
    return segments.some(
        ({ text, tags }) =>
            text.trim() && tags.some(hasAssFontSize) && (tags.some(hasAssFont) || tags.some(hasAssRotation))
    );
};

/**
 * Whether a cue is likely a sign: a translation of on-screen text or a credit. Subtitle authors usually label signs
 * with a sign style or a Sign actor, and typeset unlabeled ones with overrides that dialogue rarely combines. Cues in
 * styles for speech or song lyrics are kept even when they carry those labels or overrides.
 */
const isAssSign = ({ Style, Name, Text }: AssDialogue) => {
    // ass-compiler leaves out fields the events format doesn't list. NFKC folds full-width labels such as ＳＩＧＮ.
    const style = (Style ?? '').normalize('NFKC');
    if (assSpokenOrSungStyleRegex.test(style)) return false;
    return (
        assSignStyleRegex.test(style) ||
        assSignActorRegex.test((Name ?? '').normalize('NFKC')) ||
        isTypesetAssText(Text)
    );
};

// Character classes shared by the Netflix ruby regexes below so they cannot drift apart.
const netflixRubyKanaClass = '\\p{sc=Hira}\\p{sc=Kana}';
const netflixRubyBaseClass = `${netflixRubyKanaClass}\\p{sc=Han}々〆〤ヶA-Za-z0-9`;
// Invisible sentinel placed before a ruby base so netflixRubyRegex cannot capture back
// into preceding kanji or kana. U+2063 is an invisible separator that in practice never
// appears in subtitle text and is a valid scalar, so extension loaders accept it in
// bundled files. The optional leading match consumes it.
const netflixRubyBaseMarker = '\u2063';
const netflixRubyRegex = new RegExp(
    `${netflixRubyBaseMarker}?([${netflixRubyBaseClass}]+)\\((?=[^)]*[${netflixRubyKanaClass}])([^)]+)\\)`,
    'gu'
);
// A base is fenceable when every character is rubyable and the reading has kana before
// any closing paren, which is when netflixRubyRegex matches, so an inserted marker is
// always consumed.
const netflixRubyBaseRegex = new RegExp(`^[${netflixRubyBaseClass}]+$`, 'u');
const netflixRubyReadingRegex = new RegExp(`^[^)]*[${netflixRubyKanaClass}]`, 'u');

const isAsciiAlphaNumeric = (character: string) => /^[A-Za-z0-9]$/.test(character);

/**
 * Text can mix ascii with non-ascii in which case the ruby only applies to the last script type, e.g:
 *
 * 5G通信(つうしん) -> 通信(つうしん) (5G omitted from the ruby base)
 * さっきTwitter(ツイッター) -> Twitter(ツイッター) (さっき omitted from the ruby base)
 */
const netflixRubyTokenStartOffset = (base: string) => {
    let tokenStartOffset = 0;
    for (let i = 1; i < base.length; ++i) {
        if (isAsciiAlphaNumeric(base[i - 1]) !== isAsciiAlphaNumeric(base[i])) tokenStartOffset = i;
    }
    return tokenStartOffset;
};

interface SubtitleNode {
    start: number;
    end: number;
    text: string;
    textImage?: SubtitleTextImage;
    track: number;
    tokenization?: Tokenization;
}

/** One selected text track to export. Empty cue lists still produce an SRT file. */
interface SubtitleExportTrack {
    track: number;
    name: string;
    subtitles: SubtitleNode[];
}

const sourceBaseName = (name: string) => {
    const extensionIndex = name.lastIndexOf('.');
    return sanitize(extensionIndex === -1 ? name : name.slice(0, extensionIndex));
};

export interface TextFilter {
    regex: RegExp;
    replacement: string;
}

const sortVttCue = (a: VTTCue, b: VTTCue) => {
    if (typeof a.line === 'number' && typeof b.line === 'number') {
        if (a.line < b.line) {
            return -1;
        }

        if (a.line > b.line) {
            return 1;
        }

        if (typeof a.position === 'number' && typeof b.position === 'number') {
            if (a.position < b.position) {
                return -1;
            }

            if (a.position > b.position) {
                return 1;
            }

            return 0;
        }
    }

    return 0;
};

const sortVttCues = (list: VTTCue[]) => {
    if (list.length <= 1) {
        return list;
    }

    return list.sort(sortVttCue);
};

export default class SubtitleReader {
    private readonly _textFilter?: TextFilter;
    private readonly _removeXml: boolean;
    private readonly _convertNetflixRuby: boolean;
    private readonly _removeAssSigns: boolean;
    private readonly _pgsWorkerFactory: () => Promise<Worker>;
    private xmlParser?: XMLParser;

    constructor({
        regexFilter,
        regexFilterTextReplacement,
        subtitleHtml,
        convertNetflixRuby,
        assSigns,
        pgsParserWorkerFactory: pgsWorkerFactory,
    }: {
        regexFilter: string;
        regexFilterTextReplacement: string;
        subtitleHtml: SubtitleHtml;
        convertNetflixRuby: boolean;
        assSigns: AssSigns;
        pgsParserWorkerFactory: () => Promise<Worker>;
    }) {
        let regex: RegExp | undefined;

        try {
            regex = regexFilter.trim() === '' ? undefined : new RegExp(regexFilter, 'gv');
        } catch {
            regex = undefined;
        }

        if (regex === undefined) {
            this._textFilter = undefined;
        } else {
            this._textFilter = { regex, replacement: regexFilterTextReplacement };
        }

        this._removeXml = subtitleHtml === SubtitleHtml.remove;
        this._convertNetflixRuby = convertNetflixRuby;
        this._removeAssSigns = assSigns === AssSigns.remove;

        this._pgsWorkerFactory = pgsWorkerFactory;
    }

    /**
     * Parses selected tracks. Each outer array index becomes the cue's track
     * index; all fileParts within a group belong to that same track.
     */
    async subtitles(tracks: LoadableSubtitleTrack[]) {
        const allNodes = (
            await Promise.all(
                tracks.flatMap(({ fileParts }, track) =>
                    fileParts.map((subtitleSourceFile) => this._subtitles(subtitleSourceFile, track))
                )
            )
        ).flat();
        return this._processSubtitles(allNodes);
    }

    /**
     * Parses one ASS or SRT track incrementally, returning only new cues with stable, increasing cue IDs.
     * Feed chunks in file order with chronological cues so each batch extends the track's timeline prefix.
     * ASS requires a fixed header before dialogue; progressive SRT delimits cues on blank lines.
     * Incomplete lines or cue blocks are buffered. Call read(text, true) at EOF to flush the remaining input.
     */
    createProgressiveReader(extension: string) {
        if (extension !== 'ass' && extension !== 'srt') {
            throw new Error(`Unsupported progressive subtitle format: ${extension}`);
        }
        let pending = '';
        let section = '';
        let format: string[] | undefined;
        let cueId = 0;
        let previous: SubtitleNode | undefined;
        return {
            read: (text: string, final = false): SubtitleSourceCue[] => {
                pending += text;
                let nodes: SubtitleNode[];
                if (extension === 'srt') {
                    const blocks = pending.split(srtCueSeparatorRegex);
                    pending = final ? '' : blocks.pop()!;
                    const contents = blocks.join('\n\n');
                    if (!contents.trim()) return [];
                    nodes = this._srtSubtitles(contents, 0);
                } else {
                    const lines = pending.split(assLineBreakRegex);
                    pending = final ? '' : lines.pop()!;
                    const eventLines: string[] = [];
                    for (const line of lines) {
                        const trimmed = line.replace(/^\uFEFF/, '').trim();
                        const sectionHeader = /^\[([^\]]+)\]$/.exec(trimmed);
                        if (sectionHeader) {
                            section = sectionHeader[1].toLowerCase();
                            continue;
                        }
                        if (section !== 'events') continue;
                        if (!format && /^format\s*:/i.test(trimmed)) {
                            const parsed = parseAss(`[Events]\n${trimmed}`);
                            if (parsed.events.format.length) format = parsed.events.format;
                            continue;
                        }
                        if (!format && /^dialogue\s*:/i.test(trimmed)) {
                            throw new Error('ASS dialogue arrived before the events format');
                        }
                        if (format && trimmed) eventLines.push(line);
                    }
                    if (final && !format) {
                        throw new Error('Subtitle response did not contain an ASS events header and format');
                    }
                    if (!format || !eventLines.length) return [];
                    const tree = parseAss(`[Events]\nFormat: ${format.join(', ')}\n${eventLines.join('\n')}`);
                    nodes = this._assSubtitles(tree.events.dialogue, 0);
                }
                nodes = this._processSubtitles(nodes);
                const cues: SubtitleSourceCue[] = [];
                for (const node of nodes) {
                    if (previous && this._isSame(previous, node)) continue;
                    previous = node;
                    cues.push({
                        cueId: cueId++,
                        start: node.start,
                        end: node.end,
                        text: node.text,
                        textImage: node.textImage,
                        tokenization: node.tokenization,
                    });
                }
                return cues;
            },
        };
    }

    /**
     * ASBIMG is newline-delimited JSON of completed bitmap cues with PNG data URLs.
     * Records use milliseconds and source/image dimensions. Chunk boundaries have no meaning.
     * Completed bytes are persisted for restore, so decoding need not run again.
     */
    createProgressiveImageReader() {
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let pending = '';
        let nextCueId = 0;
        return {
            read: (chunk: ArrayBuffer, final: boolean): SubtitleSourceCue[] => {
                pending += decoder.decode(chunk, { stream: !final });
                const lines = pending.split('\n');
                pending = lines.pop() ?? '';
                if (pending.length > maximumBitmapRecordLength || (final && pending.length)) {
                    throw new Error('Incomplete or oversized bitmap subtitle record');
                }
                return lines.map((line) => {
                    if (line.length > maximumBitmapRecordLength) throw new Error('Oversized bitmap subtitle record');
                    const cue = JSON.parse(line);
                    const image = cue?.textImage;
                    if (
                        !Number.isFinite(cue?.start) ||
                        cue.start < 0 ||
                        !Number.isFinite(cue?.end) ||
                        cue.end <= cue.start ||
                        !isValidBitmapDimension(image?.screen?.width) ||
                        !isValidBitmapDimension(image?.screen?.height) ||
                        !isValidBitmapDimension(image?.image?.width) ||
                        !isValidBitmapDimension(image?.image?.height) ||
                        image.image.width > image.screen.width ||
                        image.image.height > image.screen.height ||
                        typeof image.dataUrl !== 'string' ||
                        !pngDataUrlRegex.test(image.dataUrl)
                    ) {
                        throw new Error('Invalid bitmap subtitle record');
                    }
                    return { cueId: nextCueId++, start: cue.start, end: cue.end, text: '', textImage: image };
                });
            },
        };
    }

    private _srtSubtitles(contents: string, track: number): SubtitleNode[] {
        const parser = new SrtParser({ numericTimestamps: true });
        const nodes = parser.fromSrt(contents);
        return nodes
            .map((node) => ({
                start: Math.floor((node.startTime as number) * 1000),
                end: Math.floor((node.endTime as number) * 1000),
                text: this._filterText(node.text.replace(assOverrideTagRegex, '')),
                track,
            }))
            .filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start);
    }

    private _assSubtitles(dialogues: ParsedASS['events']['dialogue'], track: number): SubtitleNode[] {
        return dialogues
            .filter((dialogue) => dialogue.Start < dialogue.End && !(this._removeAssSigns && isAssSign(dialogue)))
            .sort((a, b) => a.Start - b.Start || a.End - b.End)
            .map((dialogue) => ({
                start: Math.round(dialogue.Start * 1000),
                end: Math.round(dialogue.End * 1000),
                text: this._filterText(dialogue.Text.combined).replace(assNewLineRegex, '\n'),
                track,
            }));
    }

    private _processSubtitles(allNodes: SubtitleNode[]): SubtitleNode[] {
        allNodes.sort((a, b) => a.start - b.start);

        // Sanitize after all parser, filter, decoding, and flattening transformations.
        // Ruby tokenization runs afterwards because it relies on positions in this
        // sanitized text and does not introduce any new markup.
        for (const node of allNodes) node.text = sanitizeSubtitleHtml(node.text);

        if (this._convertNetflixRuby) {
            for (const node of allNodes) this._convertNetflixRubyToHtml(node);
        }

        return this._deduplicate(
            allNodes.filter(
                (node) => node.textImage !== undefined || hasTextContentRegex.test(removeSubtitleHtmlSafely(node.text))
            )
        );
    }

    private _deduplicate(nodes: SubtitleNode[]) {
        const deduplicated: SubtitleNode[] = [];

        for (const node of nodes) {
            if (!deduplicated.length || !this._isSame(node, deduplicated[deduplicated.length - 1])) {
                deduplicated.push(node);
            }
        }

        return deduplicated;
    }

    private _isSame(a: SubtitleNode, b: SubtitleNode) {
        if (a.textImage || b.textImage) return false;
        return a.start === b.start && a.end === b.end && a.text === b.text && a.track === b.track;
    }

    /** Parses one complete subtitle file or one fragment of a track. */
    async _subtitles(subtitleSourceFile: File, track: number): Promise<SubtitleNode[]> {
        if (subtitleSourceFile.name.endsWith(`.${ffmpegSubtitleFormats.image.extension}`)) {
            return this.createProgressiveImageReader()
                .read(await subtitleSourceFile.arrayBuffer(), true)
                .map(({ start, end, text, textImage }) => ({ start, end, text, textImage, track }));
        }

        if (subtitleSourceFile.name.endsWith('.srt') || subtitleSourceFile.name.endsWith('.subrip')) {
            return this._srtSubtitles(await subtitleSourceFile.text(), track);
        }

        if (subtitleSourceFile.name.endsWith('.vtt') || subtitleSourceFile.name.endsWith('.nfvtt')) {
            return new Promise((resolve, reject) => {
                const isFromNetflix = subtitleSourceFile.name.endsWith('.nfvtt');
                const parser = new WebVTT.Parser(window, WebVTT.StringDecoder());
                const allBuffers: VTTCue[][] = [];
                let lastTimestamp: number | undefined = undefined;
                let buffer: VTTCue[] = [];

                parser.oncue = (c: VTTCue) => {
                    const cueText = c.text.replaceAll(vttClassRegex, '').replaceAll(vttTimestampTagRegex, '');
                    c.text = this._filterText(cueText);

                    if (isFromNetflix) {
                        const lines = c.text.split('\n');
                        const newLines: string[] = [];

                        for (const line of lines) {
                            newLines.push(this._fixRTL(line));
                        }
                        c.text = newLines.join('\n');
                    }

                    const startTime = Math.floor(c.startTime * 1000);

                    if (lastTimestamp === undefined || lastTimestamp === startTime) {
                        buffer.push(c);
                    } else {
                        buffer = sortVttCues(buffer);
                        allBuffers.push(buffer);
                        buffer = [c];
                    }

                    lastTimestamp = startTime;
                };
                parser.onflush = () => {
                    buffer = sortVttCues(buffer);
                    allBuffers.push(buffer);
                    const nodes: SubtitleNode[] = [];

                    for (const buffer of allBuffers) {
                        for (const c of buffer) {
                            nodes.push({
                                start: Math.floor(c.startTime * 1000),
                                end: Math.floor(c.endTime * 1000),
                                text: c.text,
                                track: track,
                            });
                        }
                    }

                    resolve(nodes);
                };
                subtitleSourceFile
                    .text()
                    .then((text) => {
                        parser.parse(text);
                        parser.flush();
                    })
                    .catch(reject);
            });
        }

        if (subtitleSourceFile.name.endsWith('.ass')) {
            return this._assSubtitles(parseAss(await subtitleSourceFile.text()).events.dialogue, track);
        }

        if (subtitleSourceFile.name.endsWith('.ytsrv3')) {
            const text = await subtitleSourceFile.text();
            const xml = this._xmlParser().parse(text);
            const subtitleRows = xml['timedtext']['body']['p'];
            const windowStyles = [xml['timedtext']['head']?.['ws'] ?? []].flat();
            const windows = [xml['timedtext']['body']['w'] ?? []].flat();
            const popOnWindows = new Set(
                windows
                    .filter((window) =>
                        windowStyles.some((style) => style['@_id'] === window['@_ws'] && style['@_mh'] === '0')
                    )
                    .map((window) => window['@_id'])
            );
            const subtitles: SubtitleNode[] = [];

            for (let i = 0; i < subtitleRows.length; i++) {
                const row = subtitleRows[i];

                if (typeof row['@_t'] !== 'string' || typeof row['@_d'] !== 'string') {
                    continue;
                }

                const start = Number(row['@_t']);
                let duration = Number(row['@_d']);

                if (Number.isNaN(start) || Number.isNaN(duration)) {
                    continue;
                }

                const parts = [];

                if (typeof row['#text'] === 'string') {
                    parts.push(row['#text']);
                }

                const words = row['s'];

                if (words !== undefined) {
                    if (typeof words === 'object' && Array.isArray(words)) {
                        for (const word of row['s']) {
                            if (typeof word === 'string') {
                                parts.push(word);
                            } else if (typeof word['#text'] === 'string') {
                                parts.push(word['#text']);
                            }
                        }
                    } else if (typeof words['#text'] === 'string') {
                        parts.push(words['#text']);
                    }
                }

                const text = parts.join('').trim();

                if (text) {
                    const nextRow = subtitleRows[i + 1];
                    const nextReplacesPopOnWindow =
                        popOnWindows.has(row['@_w']) &&
                        nextRow?.['@_w'] === row['@_w'] &&
                        (nextRow?.['@_a'] ?? '0') === '0';

                    // Cap at a newline row or a replacement in the same pop-on window.

                    if (
                        (nextRow?.['#text'] === '\n' || nextReplacesPopOnWindow) &&
                        typeof nextRow?.['@_t'] === 'string'
                    ) {
                        const nextStart = Number(nextRow['@_t']);

                        if (!Number.isNaN(nextStart)) {
                            duration = Math.min(duration, nextStart - start);
                        }
                    }

                    subtitles.push({
                        start,
                        end: start + duration,
                        text: this._filterText(text),
                        track,
                    });
                }
            }

            return subtitles;
        }

        if (subtitleSourceFile.name.endsWith('.ytxml')) {
            const text = await subtitleSourceFile.text();
            const xml = this._xmlParser().parse(text);

            if (Object.keys(xml).length === 0) {
                return [];
            }

            const textNodes = xml['transcript']['text'];
            const subtitles: SubtitleNode[] = [];
            let overlappingCount = 0;
            let lastSubtitle: SubtitleNode | undefined;

            for (let index = 0, length = textNodes.length; index < length; index++) {
                const elm = textNodes[index];

                if (!('#text' in elm) || !('@_dur' in elm) || !('@_start' in elm)) {
                    continue;
                }

                const start = parseFloat(elm['@_start']);
                const subtitle = {
                    start: Math.floor(start * 1000),
                    end: Math.floor((start + parseFloat(elm['@_dur'])) * 1000),
                    text: this._filterText(removeSubtitleHtmlSafely(String(elm['#text']))),
                    track,
                };

                if (lastSubtitle !== undefined && lastSubtitle.end > subtitle.start) {
                    ++overlappingCount;
                }

                subtitles.push(subtitle);
                lastSubtitle = subtitle;
            }

            const probablyAutoGenerated = subtitles.length > 0 && overlappingCount / subtitles.length > 0.5;

            if (probablyAutoGenerated) {
                return subtitles.map((subtitle, index) => {
                    // Remove overlaps if possible since auto-generated YT subs almost always overlap significantly with the previous one
                    if (index < subtitles.length - 1) {
                        return {
                            ...subtitle,
                            end: Math.max(subtitle.start, Math.min(subtitles[index + 1].start - 1, subtitle.end)),
                        };
                    }

                    return subtitle;
                });
            }

            return subtitles;
        }

        if (subtitleSourceFile.name.endsWith('.sup')) {
            return this._parsePgs(subtitleSourceFile, track);
        }

        if (subtitleSourceFile.name.endsWith('.nfimsc')) {
            return this._parseNetflixImsc(await subtitleSourceFile.text(), track);
        }

        if (subtitleSourceFile.name.endsWith('.dfxp') || subtitleSourceFile.name.endsWith('ttml2')) {
            const text = await subtitleSourceFile.text();
            const parser = new DOMParser();
            const doc = parser.parseFromString(text, 'application/xml');
            const nodes = this._xmlNodePath(doc.documentElement, ['body', 'div']);
            const subtitles: SubtitleNode[] = [];

            for (let index = 0, length = nodes.length; index < length; index++) {
                const elm = nodes[index];
                const beginAttribute = elm.getAttribute('begin');
                const endAttribute = elm.getAttribute('end');

                if (beginAttribute === null || endAttribute === null) {
                    continue;
                }

                const start = this._parseTtmlTimestamp(beginAttribute);
                const end = this._parseTtmlTimestamp(endAttribute);

                // Skip cues whose timestamps did not parse to a finite number.
                if (!Number.isFinite(start) || !Number.isFinite(end)) {
                    continue;
                }

                const text = removeSubtitleHtmlSafely(elm.innerHTML);
                subtitles.push({
                    text: this._filterText(text),
                    start,
                    end,
                    track,
                });
            }

            return subtitles;
        }

        if (subtitleSourceFile.name.endsWith('.bbjson')) {
            const body = JSON.parse(await subtitleSourceFile.text()).body;
            return body.map((s: any) => ({
                text: this._filterText(s.content),
                start: s.from * 1000,
                end: s.to * 1000,
                track,
            }));
        }

        throw new Error('Unsupported subtitle file format');
    }

    private _parsePgs(subtitleSourceFile: File, track: number): Promise<SubtitleNode[]> {
        const subtitles: SubtitleNode[] = [];
        return new Promise((resolve, reject) => {
            let worker: Worker | undefined;

            void (async () => {
                worker = await this._pgsWorkerFactory();
                worker.onmessage = (e) => {
                    void (async () => {
                        switch (e.data.command) {
                            case 'subtitle': {
                                const subtitle = { ...e.data.subtitle, track };
                                const imageBlob = e.data.imageBlob;
                                subtitle.textImage.dataUrl = await this._blobToDataUrl(imageBlob);
                                subtitles.push(subtitle);
                                break;
                            }
                            case 'finished':
                                worker?.terminate();
                                resolve(subtitles);
                                break;
                            case 'error':
                                worker?.terminate();
                                reject(e.data.error);
                                break;
                        }
                    })().catch((error) => {
                        worker?.terminate();
                        reject(error);
                    });
                };
                worker.onerror = (e) => {
                    const error = e?.error ?? new Error('PGS decoding failed: ' + e?.message);
                    reject(error);
                    worker?.terminate();
                };
                const canvas = document.createElement('canvas');

                const offscreenCanvas = canvas.transferControlToOffscreen();

                // Node ReadableStream clashes with web ReadableStream
                const fileStream = subtitleSourceFile.stream() as unknown as ReadableStream;
                worker.postMessage({ fileStream, canvas: offscreenCanvas }, [fileStream, offscreenCanvas]);
            })().catch((error) => {
                worker?.terminate();
                reject(error);
            });
        });
    }

    private _blobToDataUrl(blob: Blob) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.readAsDataURL(blob);
            reader.onloadend = () => {
                resolve(reader.result);
            };
        });
    }
    private _parseTtmlTimestamp(timestamp: string, tickRate?: number) {
        // Tick-based time (e.g. IMSC 1.1): "<ticks>t" resolved against ttp:tickRate.
        const tickMatch = /^([0-9]+(?:\.[0-9]+)?)t$/.exec(timestamp);

        if (tickMatch) {
            const ticks = parseFloat(tickMatch[1]);
            // Without a tick rate the value is unparseable, so let the caller drop it.
            return tickRate && tickRate > 0 ? Math.floor((ticks / tickRate) * 1000) : NaN;
        }

        // Offset time with a metric unit, e.g. "1234ms", "12.5s", "90m", "1h".
        const offsetMatch = /^([0-9]+(?:\.[0-9]+)?)(h|m|s|ms)$/.exec(timestamp);

        if (offsetMatch) {
            const value = parseFloat(offsetMatch[1]);

            switch (offsetMatch[2]) {
                case 'h':
                    return Math.floor(value * 3600000);
                case 'm':
                    return Math.floor(value * 60000);
                case 's':
                    return Math.floor(value * 1000);
                case 'ms':
                    return Math.floor(value);
            }
        }

        // Clock time: [[HH:]MM:]SS[.mmm]
        const parts = timestamp.split(':');
        const milliseconds = Math.floor(parseFloat(parts[parts.length - 1]) * 1000);
        const minutes = parts.length < 2 ? 0 : Number(parts[parts.length - 2]);
        const hours = parts.length < 3 ? 0 : Number(parts[parts.length - 3]);

        return milliseconds + minutes * 60000 + hours * 3600000;
    }

    // Parses the Netflix IMSC 1.1 (TTML) shape seen in subtitle downloads: tick-based
    // timestamps resolved against ttp:tickRate, and furigana as tts:ruby styles
    // (a container span wrapping a base span and a text span).
    private _parseNetflixImsc(text: string, track: number): SubtitleNode[] {
        const parameterNamespace = 'http://www.w3.org/ns/ttml#parameter';
        const stylingNamespace = 'http://www.w3.org/ns/ttml#styling';
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        const root = doc.documentElement;

        // Resolve namespaced attributes by URI, falling back to the conventional prefix.
        const tickRateAttribute =
            root.getAttributeNS(parameterNamespace, 'tickRate') ?? root.getAttribute('ttp:tickRate');
        const tickRate = Number(tickRateAttribute ?? '') || undefined;

        // Map each style id to its ruby role (container/base/text), where defined.
        const rubyRoleByStyleId: { [id: string]: string } = {};

        for (const style of Array.from(doc.getElementsByTagNameNS('*', 'style'))) {
            const id = style.getAttribute('xml:id');
            const role = style.getAttributeNS(stylingNamespace, 'ruby') ?? style.getAttribute('tts:ruby');

            if (id !== null && role !== null) {
                rubyRoleByStyleId[id] = role;
            }
        }

        // A style attribute may list several style ids, so use the first ruby one.
        const rubyRoleOf = (element: Element) => {
            const styleRef = element.getAttribute('style');

            if (styleRef === null) {
                return undefined;
            }

            for (const id of styleRef.trim().split(/\s+/)) {
                const role = rubyRoleByStyleId[id];

                if (role !== undefined) {
                    return role;
                }
            }

            return undefined;
        };

        const subtitles: { node: SubtitleNode; regionY?: number; sourceIndex: number }[] = [];

        const regionYById = new Map<string, number>();
        const percentageOriginRegex = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)%\s+(?<y>[+-]?(?:\d+(?:\.\d*)?|\.\d+))%\s*$/;

        for (const region of Array.from(doc.getElementsByTagNameNS('*', 'region'))) {
            const id =
                region.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'id') ?? region.getAttribute('xml:id');
            const origin = region.getAttributeNS(stylingNamespace, 'origin') ?? region.getAttribute('tts:origin');
            const match = origin === null ? null : percentageOriginRegex.exec(origin);
            if (id !== null && match !== null) {
                const regionY = Number(match.groups!.y);
                if (Number.isFinite(regionY)) regionYById.set(id, regionY);
            }
        }

        // Collect every <p> regardless of how many <div>s the body splits them across.
        for (const [sourceIndex, paragraph] of Array.from(doc.getElementsByTagNameNS('*', 'p')).entries()) {
            const begin = paragraph.getAttribute('begin');
            const end = paragraph.getAttribute('end');
            const dur = paragraph.getAttribute('dur');

            if (begin === null || (end === null && dur === null)) {
                continue;
            }

            const start = this._parseTtmlTimestamp(begin, tickRate);
            const stop =
                end !== null
                    ? this._parseTtmlTimestamp(end, tickRate)
                    : start + this._parseTtmlTimestamp(dur!, tickRate);

            // Skip cues whose timestamps did not parse to a finite number.
            if (!Number.isFinite(start) || !Number.isFinite(stop)) {
                continue;
            }

            const regionId = paragraph.getAttribute('region');
            subtitles.push({
                node: {
                    start,
                    end: stop,
                    text: this._filterText(this._imscParagraphText(paragraph, rubyRoleOf)),
                    track,
                },
                regionY: regionId === null ? undefined : regionYById.get(regionId),
                sourceIndex,
            });
        }

        subtitles.sort((a, b) => a.node.start - b.node.start || a.sourceIndex - b.sourceIndex);

        // Netflix sometimes authors simultaneous lines in bottom-to-top XML order. The
        // region's vertical origin captures their intended visual reading order. Only use
        // it when every cue in the group has a position; otherwise retain source order.
        for (let start = 0; start < subtitles.length; ) {
            let end = start + 1;
            while (end < subtitles.length && subtitles[end].node.start === subtitles[start].node.start) {
                ++end;
            }
            const group = subtitles.slice(start, end);
            if (group.length > 1 && group.every((subtitle) => subtitle.regionY !== undefined)) {
                group.sort((a, b) => a.regionY! - b.regionY! || a.sourceIndex - b.sourceIndex);
                subtitles.splice(start, group.length, ...group);
            }
            start = end;
        }

        return subtitles.map(({ node }) => node);
    }

    // Flattens an IMSC <p> to text. Furigana renders inline as base(reading)
    // so the existing _convertNetflixRubyToHtml pass tokenizes it.
    private _imscParagraphText(node: Node, rubyRoleOf: (element: Element) => string | undefined): string {
        let text = '';

        for (const child of Array.from(node.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE) {
                text += child.nodeValue ?? '';
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                const element = child as Element;
                const tag = this._dropTagNamespace(element.tagName).toLowerCase();

                if (tag === 'br') {
                    text += '\n';
                } else if (rubyRoleOf(element) === 'container') {
                    text += this._imscRubyText(element, rubyRoleOf);
                } else {
                    text += this._imscParagraphText(element, rubyRoleOf);
                }
            }
        }

        return text;
    }

    private _imscRubyText(container: Element, rubyRoleOf: (element: Element) => string | undefined): string {
        let base = '';
        let reading = '';

        for (const child of Array.from(container.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE) {
                base += child.nodeValue ?? '';
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                const element = child as Element;

                if (rubyRoleOf(element) === 'text') {
                    reading += element.textContent ?? '';
                } else {
                    base += this._imscParagraphText(element, rubyRoleOf);
                }
            }
        }

        reading = reading.trim();

        if (reading.length === 0) {
            return base;
        }

        // Fence the base from any preceding CJK so tokenization binds the reading to this
        // base alone. Only when the shared regex is sure to match, so the marker is consumed.
        if (this._convertNetflixRuby && this._rubyBaseIsFenceable(base, reading)) {
            return `${netflixRubyBaseMarker}${base}(${reading})`;
        }

        return `${base}(${reading})`;
    }

    private _rubyBaseIsFenceable(base: string, reading: string): boolean {
        return netflixRubyBaseRegex.test(base) && netflixRubyReadingRegex.test(reading);
    }

    private _xmlNodePath(parent: Element, path: string[]): Element[] {
        if (path.length === 0) {
            const children: Element[] = [];

            for (let i = 0; i < parent.children.length; ++i) {
                const node = parent.children[i];
                children.push(node);
            }

            return children;
        }

        for (let i = 0; i < parent.children.length; ++i) {
            const node = parent.children[i];
            const tag = this._dropTagNamespace(node.tagName);

            if (tag === path[0]) {
                return this._xmlNodePath(node, path.slice(1));
            }
        }

        throw new Error('Failied to parse XML path');
    }

    private _dropTagNamespace(tag: string) {
        const colonIndex = tag.lastIndexOf(':');

        if (colonIndex !== -1) {
            return tag.substring(colonIndex + 1);
        }

        return tag;
    }

    private _fixRTL(line: string): string {
        const index1 = line.indexOf('&lrm;');
        const index2 = line.indexOf('&rlm;');
        let newLine = '';

        if (index1 > -1) {
            newLine = line.substring(0, index1) + '\u202a' + line.substring(index1 + 5) + '\u202c';
            return this._fixRTL(newLine);
        } else if (index2 > -1) {
            newLine = line.substring(0, index2) + '\u202b' + line.substring(index2 + 5) + '\u202c';
            return this._fixRTL(newLine);
        }

        return line;
    }

    private _convertNetflixRubyToHtml(node: SubtitleNode) {
        if (!node.text) {
            return;
        }

        const tokens: Token[] = [];
        let currentLengthChangeDueToStringReplacement = 0;
        node.text = node.text.replace(netflixRubyRegex, (_match, base, reading, offset) => {
            const adjustedOffset = offset + currentLengthChangeDueToStringReplacement;
            const tokenStartOffset = _match.startsWith(netflixRubyBaseMarker) ? 0 : netflixRubyTokenStartOffset(base);
            const tokenBase = base.substring(tokenStartOffset);
            tokens.push({
                pos: [adjustedOffset + tokenStartOffset, adjustedOffset + base.length],
                readings: [{ pos: [0, tokenBase.length], reading }],
                states: [],
            });
            currentLengthChangeDueToStringReplacement += base.length - _match.length;
            return base;
        });
        if (tokens.length > 0) {
            node.tokenization = { tokens };
        }
    }

    private _xmlParser() {
        if (this.xmlParser === undefined) {
            this.xmlParser = new XMLParser({
                ignoreAttributes: false,
                trimValues: false,
                parseTagValue: false,
                parseAttributeValue: false,
                htmlEntities: true,
            });
        }

        return this.xmlParser;
    }

    private _filterText(text: string): string {
        if (this._textFilter !== undefined) {
            const { regex, replacement } = this._textFilter;

            // Boundary controls can prevent an anchored filter from matching. Retry
            // only to detect empty cues; preserve bidi marks in meaningful text.
            if (text.search(regex) === -1) {
                const trimmed = text.replace(nonContentAtEdgesRegex, '');
                if (trimmed !== text) {
                    const retried = trimmed.replace(regex, replacement);
                    if (!hasTextContentRegex.test(removeSubtitleHtmlSafely(retried))) return '';
                }
            }

            text = text.replace(regex, replacement).trim();
        }

        if (this._removeXml) text = removeSubtitleHtmlSafely(text);
        return text;
    }

    subtitlesToSrt(subtitles: SubtitleNode[]) {
        return subtitlesToSrt(subtitles);
    }

    /**
     * Exports selected text tracks as one SRT or a ZIP, retaining their slot indexes.
     * Callers omit unused slots and image tracks, and supply source or playback cue timing.
     */
    createSrtDownload(
        tracks: readonly SubtitleExportTrack[],
        fallbackName: string
    ): { blob: Blob; name: string } | undefined {
        if (tracks.length === 0) return;

        const fallbackBaseName = sourceBaseName(fallbackName) || 'subtitles';
        const files = [...tracks]
            .sort((left, right) => left.track - right.track)
            .map(({ track, name, subtitles }) => ({
                name: sanitize(`[Track${track + 1}]${sourceBaseName(name) || fallbackBaseName}.srt`),
                srt: this.subtitlesToSrt(subtitles),
            }));
        if (files.length === 1) {
            return { name: files[0].name, blob: new Blob([files[0].srt], { type: 'text/plain' }) };
        }

        return {
            name: `${fallbackBaseName}.zip`,
            blob: new Blob([zipSync(Object.fromEntries(files.map(({ name, srt }) => [name, strToU8(srt)])))], {
                type: 'application/zip',
            }),
        };
    }
}
