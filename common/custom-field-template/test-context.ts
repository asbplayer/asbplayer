import type { SubtitleModel } from '@project/common/model';
import type { ExprContext } from '@project/common/custom-field-template/context';

export const subtitle = (
    text: string,
    start: number,
    end: number,
    overrides: Partial<SubtitleModel> = {}
): SubtitleModel => ({
    text,
    start,
    end,
    originalStart: start,
    originalEnd: end,
    track: 0,
    ...overrides,
});

const emptyContext: ExprContext = {
    word: '',
    definition: '',
    sentence: '',
    source: '',
    url: '',
    track1: '',
    track2: '',
    track3: '',
    tags: '',
    subtitle_start_ms: '',
    subtitle_end_ms: '',
    subtitle_duration_ms: '',
    subtitle_display_time: '',
    media_file_name: '',
    subtitle_file_name: '',
    deck: '',
    note_type: '',
    word_reading: '',
    word_frequency: '',
    word_status: '',
    word_gloss: '',
    word_pitch_accent: '',
    subtitle_furigana: '',
    surroundingWindow: { subtitles: [], cueIndex: -1 },
};

/** An `ExprContext` with empty values, for tests that only care about a few. */
export const exprContext = (overrides: Partial<ExprContext> = {}): ExprContext => ({
    ...emptyContext,
    ...overrides,
});
