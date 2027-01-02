import type { SubtitleModel } from '@project/common/model';
import hotkeys from 'hotkeys-js';
import type { KeyBindName, KeyBindSet, SeekableTracks, TokenJumpTarget } from '@project/common/settings';
import { TokenState, TokenStatus } from '@project/common/settings';
import { isTrackSeekable } from '@project/common/util/bitset';
import { adjacentSubtitle } from '@project/common/util';

export type RecipeShortcut = 'cycleForward' | 'cycleBackward' | number;

export interface KeyBinder {
    bindRecipes(
        onRecipe: (event: KeyboardEvent, action: RecipeShortcut) => void,
        disabledGetter: () => boolean,
        subtitlesGetter: () => readonly SubtitleModel[] | undefined,
        capture?: boolean
    ): () => void;
    bindCopy<T extends SubtitleModel = SubtitleModel>(
        onCopy: (event: KeyboardEvent, subtitle: T) => void,
        disabledGetter: () => boolean,
        subtitleGetter: () => T | undefined,
        capture?: boolean
    ): () => void;
    bindCopyCurrentSubtitle(
        copyCurrentSubtitle: (event: KeyboardEvent) => boolean,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindAnkiExport(
        onAnkiExport: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindUpdateLastCard(
        onUpdateLastCard: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindExportCard(
        onExportCard: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindTakeScreenshot(
        onTakeScreenshot: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindSeekToSubtitle(
        onSeekToSubtitle: (event: KeyboardEvent, subtitle: SubtitleModel) => void,
        disabledGetter: () => boolean,
        timeGetter: () => number,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        seekableTracksGetter: () => SeekableTracks,
        capture?: boolean
    ): () => void;
    bindSeekToBeginningOfCurrentSubtitle(
        onSeekToBeginningOfCurrentSubtitle: (event: KeyboardEvent, subtitle: SubtitleModel) => void,
        disabledGetter: () => boolean,
        timeGetter: () => number,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        seekableTracksGetter: () => SeekableTracks,
        capture?: boolean
    ): () => void;
    bindSeekBackwardOrForward(
        onSeekBackwardOrForward: (event: KeyboardEvent, forward: boolean) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindOffsetToSubtitle(
        onOffsetChange: (event: KeyboardEvent, newOffset: number) => void,
        disabledGetter: () => boolean,
        timeGetter: () => number,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        seekableTracksGetter: () => SeekableTracks,
        capture?: boolean
    ): () => void;
    bindAdjustOffset(
        onOffsetChange: (event: KeyboardEvent, newOffset: number) => void,
        disabledGetter: () => boolean,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        capture?: boolean
    ): () => void;
    bindResetOffet(
        onResetOffset: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindAdjustPlaybackRate(
        onAdjustPlaybackRate: (event: KeyboardEvent, increase: boolean) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleSubtitles(
        onToggleSubtitles: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleSubtitleTrackInVideo(
        onToggleSubtitleTrack: (event: KeyboardEvent, extra: any) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleSubtitleTrackInList(
        onToggleSubtitleTrackInList: (event: KeyboardEvent, extra: any) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindUnblurTrack(
        onUnblurTrack: (event: KeyboardEvent, track: number) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindPlay(onPlay: (event: KeyboardEvent) => void, disabledGetter: () => boolean, capture?: boolean): () => void;
    bindAutoPause(
        onAutoPause: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindCondensedPlayback(
        onCondensedPlayback: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindFastForwardPlayback(
        onFastForwardPlayback: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleSidePanel(
        onToggleSidePanel: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleRepeat(
        onToggleRepeat: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindCycleAutoPauseResumeMode(
        onCycleAutoPauseResumeMode: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleSubtitleVisibility(
        onToggleSubtitleVisibility: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleRecording(
        onToggleRecording: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindSelectSubtitleTrack(
        onSelectSubtitleTrack: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindAdjustSubtitlePositionOffset(
        onAdjustSubtitlePositionOffset: (event: KeyboardEvent, increase: boolean) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindAdjustTopSubtitlePositionOffset(
        onAdjustTopSubtitlePositionOffset: (event: KeyboardEvent, increase: boolean) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindOpenStatistics(
        onOpenStatistics: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindMarkHoveredToken(
        onMarkHoveredToken: (event: KeyboardEvent, tokenStatus: TokenStatus) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindToggleHoveredTokenIgnored(
        onToggleHoveredTokenIgnored: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
    bindJumpToToken(
        onJumpToToken: (event: KeyboardEvent, target: TokenJumpTarget, forward: boolean) => boolean,
        disabledGetter: () => boolean,
        capture?: boolean
    ): () => void;
}

export class DefaultKeyBinder implements KeyBinder {
    private readonly keyBindSet: KeyBindSet;

    constructor(keyBindSet: KeyBindSet) {
        this.keyBindSet = keyBindSet;
    }

    bindCopyCurrentSubtitle(
        copyCurrentSubtitle: (event: KeyboardEvent) => boolean,
        disabledGetter: () => boolean,
        capture = false
    ) {
        return this._bind('copyCurrentSubtitle', capture, (event) => {
            if (disabledGetter() || !copyCurrentSubtitle(event)) return false;

            event.preventDefault();
            event.stopImmediatePropagation();
            return true;
        });
    }

    bindCopy<T extends SubtitleModel = SubtitleModel>(
        onCopy: (event: KeyboardEvent, subtitle: T) => void,
        disabledGetter: () => boolean,
        subtitleGetter: () => T | undefined,
        capture = false
    ) {
        const handler = this.copyHandler(onCopy, disabledGetter, subtitleGetter);
        return this._bind('copySubtitle', capture, handler);
    }

    copyHandler<T extends SubtitleModel>(
        onCopy: (event: KeyboardEvent, subtitle: T) => void,
        disabledGetter: () => boolean,
        subtitleGetter: () => T | undefined
    ) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            const subtitle = subtitleGetter();

            if (!subtitle) {
                return false;
            }

            onCopy(event, subtitle);
            return true;
        };
    }

    bindAnkiExport(onAnkiExport: (event: KeyboardEvent) => void, disabledGetter: () => boolean, capture = false) {
        const handler = this.ankiExportHandler(onAnkiExport, disabledGetter);
        return this._bind('ankiExport', capture, handler);
    }

    ankiExportHandler(onAnkiExport: (event: KeyboardEvent) => void, disabledGetter: () => boolean) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onAnkiExport(event);
            return true;
        };
    }

    bindUpdateLastCard(
        onUpdateLastCard: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = this.updateLastCardHandler(onUpdateLastCard, disabledGetter);
        return this._bind('updateLastCard', capture, handler);
    }

    updateLastCardHandler(onUpdateLastCard: (event: KeyboardEvent) => void, disabledGetter: () => boolean) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onUpdateLastCard(event);
            return true;
        };
    }

    bindExportCard(onExportCard: (event: KeyboardEvent) => void, disabledGetter: () => boolean, capture = false) {
        const handler = this.exportCardHandler(onExportCard, disabledGetter);
        return this._bind('exportCard', capture, handler);
    }

    exportCardHandler(onExportCard: (event: KeyboardEvent) => void, disabledGetter: () => boolean) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onExportCard(event);
            return true;
        };
    }

    bindTakeScreenshot(
        onTakeScreenshot: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = this.takeScreenshotHandler(onTakeScreenshot, disabledGetter);
        return this._bind('takeScreenshot', capture, handler);
    }

    takeScreenshotHandler(onTakeScreenshot: (event: KeyboardEvent) => void, disabledGetter: () => boolean) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onTakeScreenshot(event);
            return true;
        };
    }

    bindToggleRecording(
        onToggleRecording: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = this.takeScreenshotHandler(onToggleRecording, disabledGetter);
        return this._bind('toggleRecording', capture, handler);
    }

    toggleRecordingHandler(onToggleRecording: (event: KeyboardEvent) => void, disabledGetter: () => boolean) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleRecording(event);
            return true;
        };
    }

    bindSelectSubtitleTrack(
        onSelectSubtitleTrack: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = this.selectSubtitleTrackHandler(onSelectSubtitleTrack, disabledGetter);
        return this._bind('selectSubtitleTrack', capture, handler);
    }

    selectSubtitleTrackHandler(onSelectSubtitleTrack: (event: KeyboardEvent) => void, disabledGetter: () => boolean) {
        return (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onSelectSubtitleTrack(event);
            return true;
        };
    }

    bindSeekToSubtitle(
        onSeekToSubtitle: (event: KeyboardEvent, subtitle: SubtitleModel) => void,
        disabledGetter: () => boolean,
        timeGetter: () => number,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        seekableTracksGetter: () => SeekableTracks,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, forward: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            const subtitles = subtitlesGetter();

            if (!subtitles || subtitles.length === 0) {
                return false;
            }

            const subtitle = adjacentSubtitle(forward, timeGetter(), subtitles, seekableTracksGetter());

            if (subtitle !== null && subtitle.start >= 0 && subtitle.end >= 0) {
                onSeekToSubtitle(event, subtitle);
                return true;
            }

            return false;
        };
        const previousHandler = (event: KeyboardEvent) => delegate(event, false);
        const nextHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindPrevious = this._bind('seekToPreviousSubtitle', capture, previousHandler);
        const unbindNext = this._bind('seekToNextSubtitle', capture, nextHandler);
        return () => {
            unbindPrevious();
            unbindNext();
        };
    }

    bindSeekToBeginningOfCurrentSubtitle(
        onSeekToBeginningOfCurrentSubtitle: (event: KeyboardEvent, subtitle: SubtitleModel) => void,
        disabledGetter: () => boolean,
        timeGetter: () => number,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        seekableTracksGetter: () => SeekableTracks,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            const subtitles = subtitlesGetter();

            if (!subtitles || subtitles.length === 0) {
                return false;
            }

            const subtitle = this._currentOrPreviousSubtitle(timeGetter(), subtitles, seekableTracksGetter());

            if (subtitle !== undefined && subtitle.start >= 0 && subtitle.end >= 0) {
                onSeekToBeginningOfCurrentSubtitle(event, subtitle);
                return true;
            }

            return false;
        };
        return this._bind('seekToBeginningOfCurrentSubtitle', capture, handler);
    }

    _currentOrPreviousSubtitle(time: number, subtitles: SubtitleModel[], seekableTracks: SeekableTracks) {
        const now = time;
        let currentSubtitle: SubtitleModel | undefined;
        let previousSubtitle: SubtitleModel | undefined;
        let minDiff = Number.MAX_SAFE_INTEGER;

        for (let i = 0; i < subtitles.length; ++i) {
            const s = subtitles[i];

            if (!isTrackSeekable(seekableTracks, s.track) || s.start < 0 || s.end < 0) {
                continue;
            }

            const diff = now - s.start;

            if (now >= s.start && now < s.end) {
                if (diff < minDiff) {
                    currentSubtitle = s;
                    minDiff = diff;
                }
            } else if (now > s.end) {
                previousSubtitle = s;
            }
        }

        return currentSubtitle ? currentSubtitle : previousSubtitle;
    }

    bindSeekBackwardOrForward(
        onSeekBackwardOrForward: (event: KeyboardEvent, forward: boolean) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, forward: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            onSeekBackwardOrForward(event, forward);
            return true;
        };
        const backHandler = (event: KeyboardEvent) => delegate(event, false);
        const nextHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindBack = this._bind('seekBackward', capture, backHandler);
        const unbindNext = this._bind('seekForward', capture, nextHandler);
        return () => {
            unbindBack();
            unbindNext();
        };
    }

    bindOffsetToSubtitle(
        onOffsetChange: (event: KeyboardEvent, newOffset: number) => void,
        disabledGetter: () => boolean,
        timeGetter: () => number,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        seekableTracksGetter: () => SeekableTracks,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, forward: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            const subtitles = subtitlesGetter();

            if (!subtitles || subtitles.length === 0) {
                return false;
            }

            const time = timeGetter();
            const subtitle = adjacentSubtitle(forward, time, subtitles, seekableTracksGetter());

            if (subtitle !== null) {
                const subtitleStart = subtitle.originalStart;
                const newOffset = time - subtitleStart;
                onOffsetChange(event, newOffset);
                return true;
            }

            return false;
        };
        const previousHandler = (event: KeyboardEvent) => delegate(event, false);
        const nextHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindPrevious = this._bind('adjustOffsetToPreviousSubtitle', capture, previousHandler);
        const unbindNext = this._bind('adjustOffsetToNextSubtitle', capture, nextHandler);
        return () => {
            unbindPrevious();
            unbindNext();
        };
    }

    bindAdjustOffset(
        onOffsetChange: (event: KeyboardEvent, newOffset: number) => void,
        disabledGetter: () => boolean,
        subtitlesGetter: () => SubtitleModel[] | undefined,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, increase: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            const subtitles = subtitlesGetter();

            if (!subtitles || subtitles.length === 0) {
                return false;
            }

            const currentOffset = subtitles[0].start - subtitles[0].originalStart;
            const newOffset = currentOffset + (increase ? 100 : -100);
            onOffsetChange(event, newOffset);
            return true;
        };

        const decreaseHandler = (event: KeyboardEvent) => delegate(event, false);
        const increaseHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindDecrease = this._bind('decreaseOffset', capture, decreaseHandler);
        const unbindIncrease = this._bind('increaseOffset', capture, increaseHandler);
        return () => {
            unbindDecrease();
            unbindIncrease();
        };
    }

    bindResetOffet(
        onResetOffset: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture?: boolean | undefined
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onResetOffset(event);
            return true;
        };

        return this._bind('resetOffset', capture ?? false, handler);
    }

    bindAdjustPlaybackRate(
        onAdjustPlaybackRate: (event: KeyboardEvent, increase: boolean) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, increase: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            onAdjustPlaybackRate(event, increase);
            return true;
        };
        const decreaseHandler = (event: KeyboardEvent) => delegate(event, false);
        const increaseHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindDecrease = this._bind('decreasePlaybackRate', capture, decreaseHandler);
        const unbindIncrease = this._bind('increasePlaybackRate', capture, increaseHandler);
        return () => {
            unbindDecrease();
            unbindIncrease();
        };
    }

    bindAdjustSubtitlePositionOffset(
        onAdjustSubtitlePositionOffset: (event: KeyboardEvent, increase: boolean) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, increase: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            onAdjustSubtitlePositionOffset(event, increase);
            return true;
        };

        const decreaseHandler = (event: KeyboardEvent) => delegate(event, false);
        const increaseHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindDecrease = this._bind('moveBottomSubtitlesDown', capture, decreaseHandler);
        const unbindIncrease = this._bind('moveBottomSubtitlesUp', capture, increaseHandler);

        return () => {
            unbindDecrease();
            unbindIncrease();
        };
    }

    bindAdjustTopSubtitlePositionOffset(
        onAdjustTopSubtitlePositionOffset: (event: KeyboardEvent, increase: boolean) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const delegate = (event: KeyboardEvent, increase: boolean) => {
            if (disabledGetter()) {
                return false;
            }

            onAdjustTopSubtitlePositionOffset(event, increase);
            return true;
        };

        const decreaseHandler = (event: KeyboardEvent) => delegate(event, false);
        const increaseHandler = (event: KeyboardEvent) => delegate(event, true);

        const unbindDecrease = this._bind('moveTopSubtitlesUp', capture, decreaseHandler);
        const unbindIncrease = this._bind('moveTopSubtitlesDown', capture, increaseHandler);

        return () => {
            unbindDecrease();
            unbindIncrease();
        };
    }

    bindToggleSubtitles(
        onToggleSubtitles: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleSubtitles(event);
            return true;
        };
        return this._bind('toggleSubtitles', capture, handler);
    }

    bindToggleSubtitleTrackInVideo(
        onToggleSubtitleTrack: (event: KeyboardEvent, extra: any) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const names = ['toggleVideoSubtitleTrack1', 'toggleVideoSubtitleTrack2', 'toggleVideoSubtitleTrack3'] as const;
        const delegate = (event: KeyboardEvent, track: number) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleSubtitleTrack(event, track);
            return true;
        };
        const unbindHandlers = names.map((name, i) => this._bind(name, capture, (event) => delegate(event, i)));

        return () => unbindHandlers.forEach((unbindHandler) => unbindHandler());
    }

    bindToggleSubtitleTrackInList(
        onToggleSubtitleTrackInList: (event: KeyboardEvent, extra: any) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const names = [
            'toggleAsbplayerSubtitleTrack1',
            'toggleAsbplayerSubtitleTrack2',
            'toggleAsbplayerSubtitleTrack3',
        ] as const;
        const delegate = (event: KeyboardEvent, track: number) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleSubtitleTrackInList(event, track);
            return true;
        };
        const unbindHandlers = names.map((name, i) => this._bind(name, capture, (event) => delegate(event, i)));

        return () => unbindHandlers.forEach((unbindHandler) => unbindHandler());
    }

    bindUnblurTrack(
        onUnblurTrack: (event: KeyboardEvent, track: number) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const names = ['unblurAsbplayerTrack1', 'unblurAsbplayerTrack2', 'unblurAsbplayerTrack3'] as const;
        const delegate = (event: KeyboardEvent, track: number) => {
            if (disabledGetter()) {
                return false;
            }

            onUnblurTrack(event, track);
            return true;
        };
        const unbindHandlers = names.map((name, i) => this._bind(name, capture, (event) => delegate(event, i)));

        return () => unbindHandlers.forEach((unbindHandler) => unbindHandler());
    }

    bindPlay(onPlay: (event: KeyboardEvent) => void, disabledGetter: () => boolean, capture = false) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onPlay(event);
            return true;
        };

        return this._bind('togglePlay', capture, handler);
    }

    bindAutoPause(onAutoPause: (event: KeyboardEvent) => void, disabledGetter: () => boolean, capture = false) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onAutoPause(event);
            return true;
        };

        return this._bind('toggleAutoPause', capture, handler);
    }

    bindCondensedPlayback(
        onCondensedPlayback: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onCondensedPlayback(event);
            return true;
        };

        return this._bind('toggleCondensedPlayback', capture, handler);
    }

    bindFastForwardPlayback(
        onFastForwardPlayback: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onFastForwardPlayback(event);
            return true;
        };

        return this._bind('toggleFastForwardPlayback', capture, handler);
    }

    bindToggleSidePanel(
        onToggleSidePanel: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleSidePanel(event);
            return true;
        };

        return this._bind('toggleSidePanel', capture, handler);
    }

    bindRecipes(
        onRecipe: (event: KeyboardEvent, action: RecipeShortcut) => void,
        disabledGetter: () => boolean,
        subtitlesGetter: () => readonly SubtitleModel[] | undefined,
        capture = false
    ): () => void {
        const bindings: [keyof KeyBindSet, RecipeShortcut][] = [
            ['cycleRecipesForward', 'cycleForward'],
            ['cycleRecipesBackward', 'cycleBackward'],
            ...Array.from({ length: 10 }, (_, index): [keyof KeyBindSet, number] => [
                `toggleRecipe${index + 1}` as keyof KeyBindSet,
                index,
            ]),
        ];
        const unbind = bindings.map(([key, action]) =>
            this._bind(key, capture, (event: KeyboardEvent) => {
                if (disabledGetter() || !subtitlesGetter()?.length) return false;
                onRecipe(event, action);
                return true;
            })
        );
        return () => unbind.forEach((callback) => callback());
    }

    bindToggleRepeat(onToggleRepeat: (event: KeyboardEvent) => void, disabledGetter: () => boolean, capture = false) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleRepeat(event);
            return true;
        };

        return this._bind('toggleRepeat', capture, handler);
    }

    bindCycleAutoPauseResumeMode(
        onCycleAutoPauseResumeMode: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onCycleAutoPauseResumeMode(event);
            return true;
        };

        return this._bind('cycleAutoPauseResumeMode', capture, handler);
    }

    bindToggleSubtitleVisibility(
        onToggleSubtitleVisibility: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleSubtitleVisibility(event);
            return true;
        };

        return this._bind('toggleSubtitleVisibility', capture, handler);
    }

    bindOpenStatistics(
        onOpenStatistics: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onOpenStatistics(event);
            return true;
        };
        return this._bind('openStatistics', capture, handler);
    }

    bindMarkHoveredToken(
        onMarkHoveredToken: (event: KeyboardEvent, tokenStatus: TokenStatus) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const names = [
            'markHoveredToken0',
            'markHoveredToken1',
            'markHoveredToken2',
            'markHoveredToken3',
            'markHoveredToken4',
            'markHoveredToken5',
        ] as const;
        const delegate = (event: KeyboardEvent, tokenStatus: TokenStatus) => {
            if (disabledGetter()) {
                return false;
            }

            onMarkHoveredToken(event, tokenStatus);
            return true;
        };
        const unbindHandlers = names.map((name, i) => this._bind(name, capture, (event) => delegate(event, i)));

        return () => unbindHandlers.forEach((unbindHandler) => unbindHandler());
    }

    bindToggleHoveredTokenIgnored(
        onToggleHoveredTokenIgnored: (event: KeyboardEvent) => void,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const handler = (event: KeyboardEvent) => {
            if (disabledGetter()) {
                return false;
            }

            onToggleHoveredTokenIgnored(event);
            return true;
        };
        return this._bind('toggleHoveredTokenIgnored', capture, handler);
    }

    bindJumpToToken(
        onJumpToToken: (event: KeyboardEvent, target: TokenJumpTarget, forward: boolean) => boolean,
        disabledGetter: () => boolean,
        capture = false
    ) {
        const tokenKeyBinds: [TokenJumpTarget, KeyBindName, KeyBindName][] = [
            [{ kind: 'any' }, 'jumpToPreviousToken', 'jumpToNextToken'],
            [
                { kind: 'status', value: TokenStatus.UNCOLLECTED },
                'jumpToPreviousTokenStatus0',
                'jumpToNextTokenStatus0',
            ],
            [{ kind: 'status', value: TokenStatus.UNKNOWN }, 'jumpToPreviousTokenStatus1', 'jumpToNextTokenStatus1'],
            [{ kind: 'status', value: TokenStatus.LEARNING }, 'jumpToPreviousTokenStatus2', 'jumpToNextTokenStatus2'],
            [{ kind: 'status', value: TokenStatus.GRADUATED }, 'jumpToPreviousTokenStatus3', 'jumpToNextTokenStatus3'],
            [{ kind: 'status', value: TokenStatus.YOUNG }, 'jumpToPreviousTokenStatus4', 'jumpToNextTokenStatus4'],
            [{ kind: 'status', value: TokenStatus.MATURE }, 'jumpToPreviousTokenStatus5', 'jumpToNextTokenStatus5'],
            [{ kind: 'state', value: TokenState.IGNORED }, 'jumpToPreviousTokenState0', 'jumpToNextTokenState0'],
        ];
        const delegate = (event: KeyboardEvent, target: TokenJumpTarget, forward: boolean) => {
            if (disabledGetter()) return false;

            return onJumpToToken(event, target, forward);
        };
        const unbindHandlers = tokenKeyBinds.flatMap(([target, previousName, nextName]) => [
            this._bind(previousName, capture, (event) => delegate(event, target, false)),
            this._bind(nextName, capture, (event) => delegate(event, target, true)),
        ]);

        return () => {
            for (const unbindHandler of unbindHandlers) unbindHandler();
        };
    }

    protected _bind(name: KeyBindName, capture: boolean, handler: (event: KeyboardEvent) => boolean): () => void {
        const shortcut = this.keyBindSet[name].keys;

        if (!shortcut) {
            return () => {};
        }

        let handled: boolean | undefined = undefined;

        const wrappedHandler = (event: KeyboardEvent) => {
            if (event.type === 'keydown') {
                handled = handler(event);
            } else if (event.type === 'keyup') {
                if (handled) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }

                handled = undefined;
            }
        };

        hotkeys(shortcut, { capture, keydown: true, keyup: true }, wrappedHandler);
        return () => hotkeys.unbind(shortcut, wrappedHandler);
    }
}
