import { asbError, asbTrace } from '@project/common/log';
import { ensureStoragePersisted, retryWithAnimationFrame } from '@project/common/util';
import type {
    OpenStatisticsMessage,
    SettingsUpdatedMessage,
    ToggleSubtitlesInListFromVideoMessage,
    ToggleSubtitlesMessage,
    VideoToExtensionCommand,
} from '@project/common';
import { PlayMode } from '@project/common';
import type { KeyBindName, KeyBindSet } from '@project/common/settings';
import { ApplyStrategy, TokenState } from '@project/common/settings';
import { NamedKeyBinder } from '@project/common/key-binder';
import { findAdjacentTokenJumpMatch } from '@project/common/annotations/token-navigation';
import { showTokenCollectionFeedback } from '@project/common/annotations/dom-token-feedback';
import type { TokenSelectionLocation } from '@project/common/annotations/token-navigation';
import type Binding from '@project/extension/src/services/binding';
import { send } from '@project/extension/src/services/messaging';
import i18n from 'i18next';

type Unbinder = (() => void) | false;

export default class KeyBindings {
    private _keyBinder: NamedKeyBinder | undefined;

    private _unbindRecipes?: () => void;
    private _unbindCopyCurrentSubtitle?: () => void;
    private _unbindPlay: Unbinder = false;
    private _unbindAutoPause: Unbinder = false;
    private _unbindCondensedPlayback: Unbinder = false;
    private _unbindFastForwardPlayback: Unbinder = false;
    private _unbindSeekToSubtitle: Unbinder = false;
    private _unbindSeekToBeginningOfCurrentSubtitle?: Unbinder = false;
    private _unbindSeekBackwardOrForward?: Unbinder = false;
    private _unbindToggleSubtitles: Unbinder = false;
    private _unbindToggleSubtitleTrackInVideo?: Unbinder = false;
    private _unbindToggleSubtitleTrackInList?: Unbinder = false;
    private _unbindUnblurTrack?: Unbinder = false;
    private _unbindOffsetToSubtitle?: Unbinder = false;
    private _unbindAdjustOffset?: Unbinder = false;
    private _unbindResetOffset?: Unbinder = false;
    private _unbindAdjustPlaybackRate?: Unbinder = false;
    private _unbindToggleRepeat: Unbinder = false;
    private _unbindCycleAutoPauseResumeMode: Unbinder = false;
    private _unbindToggleSubtitleVisibility: Unbinder = false;
    private _unbindAdjustSubtitlePositionOffset: Unbinder = false;
    private _unbindAdjustTopSubtitlePositionOffset: Unbinder = false;
    private _unbindOpenStatistics?: Unbinder = false;
    private _unbindMarkHoveredToken?: Unbinder = false;
    private _unbindToggleHoveredTokenIgnored?: Unbinder = false;
    private _unbindJumpToToken?: Unbinder = false;
    private _cancelTokenSelectionRetry?: () => void;

    private _bound: boolean;

    constructor() {
        this._bound = false;
    }

    setKeyBindSet(context: Binding, keyBindSet: KeyBindSet) {
        this._keyBinder = new NamedKeyBinder(keyBindSet);
        this.unbind();
        this.bind(context);
    }

    runShortcut(name: KeyBindName): boolean {
        return this._keyBinder?.run(name) ?? false;
    }

    bind(context: Binding) {
        if (!this._keyBinder) {
            return;
        }

        if (this._bound) {
            this.unbind();
        }

        this._unbindRecipes = this._keyBinder.bindRecipes(
            (event, action) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                void context
                    .selectRecipe(action)
                    .catch((error) => asbError('playback/recipe', 'Recipe shortcut failed', { action, error }));
            },
            () => !context.synced,
            () => context.subtitleController.subtitles,
            true
        );

        // Reject synthetic KeyboardEvents (!event.isTrusted) so a host page cannot dispatch fake keypresses to
        // trigger background clipboard writes through the content script.
        this._unbindCopyCurrentSubtitle = this._keyBinder.bindCopyCurrentSubtitle(
            (event) => event.isTrusted && context.subtitleController.copyCurrentSubtitle(),
            () => !context.synced,
            true
        );

        this._unbindPlay = this._keyBinder.bindPlay(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                if (context.video.paused) {
                    void context.play();
                } else {
                    context.pause();
                }
            },
            () => !context.synced,
            true
        );

        this._unbindAutoPause = this._keyBinder.bindAutoPause(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.togglePlayMode(PlayMode.autoPause);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindCondensedPlayback = this._keyBinder.bindCondensedPlayback(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.togglePlayMode(PlayMode.condensed);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindToggleRepeat = this._keyBinder.bindToggleRepeat(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.togglePlayMode(PlayMode.repeat);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindCycleAutoPauseResumeMode = this._keyBinder.bindCycleAutoPauseResumeMode(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.cycleAutoPauseResumeMode();
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindToggleSubtitleVisibility = this._keyBinder.bindToggleSubtitleVisibility(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.toggleSubtitleVisibility();
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindFastForwardPlayback = this._keyBinder.bindFastForwardPlayback(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.togglePlayMode(PlayMode.fastForward);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindSeekToSubtitle = this._keyBinder.bindSeekToSubtitle(
            (event, subtitle) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                void context.seek(subtitle.start);
            },
            () => context.subtitleController.subtitles.length === 0,
            () => context.currentTimeMs,
            () => context.subtitleController.subtitles,
            () => context.seekableTracks,
            true
        );

        this._unbindSeekBackwardOrForward = this._keyBinder.bindSeekBackwardOrForward(
            (event, forward) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                if (forward) {
                    void context.seek(context.currentTimeMs + context.seekDurationMs);
                } else {
                    void context.seek(Math.max(0, context.currentTimeMs - context.seekDurationMs));
                }
            },
            () => !context.synced,
            true
        );

        this._unbindSeekToBeginningOfCurrentSubtitle = this._keyBinder.bindSeekToBeginningOfCurrentSubtitle(
            (event, subtitle) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                void context.seek(subtitle.start);
                if (context.alwaysPlayOnSubtitleRepeat) void context.play();
            },
            () => context.subtitleController.subtitles.length === 0,
            () => context.currentTimeMs,
            () => context.subtitleController.subtitles,
            () => context.seekableTracks,
            true
        );

        this._unbindToggleSubtitles = this._keyBinder.bindToggleSubtitles(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                const toggleSubtitlesCommand: VideoToExtensionCommand<ToggleSubtitlesMessage> = {
                    sender: 'asbplayer-video',
                    message: {
                        command: 'toggle-subtitles',
                    },
                    src: context.registeredVideoSrc,
                };

                send(toggleSubtitlesCommand);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindToggleSubtitleTrackInVideo = this._keyBinder.bindToggleSubtitleTrackInVideo(
            (event, track) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.subtitleController.disabledSubtitleTracks[track] =
                    !context.subtitleController.disabledSubtitleTracks[track];
                asbTrace('playback/subtitles', 'Toggled subtitle track display', {
                    track,
                    disabled: context.subtitleController.disabledSubtitleTracks[track],
                });
                context.subtitleController.refreshShowingSubtitles();
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindUnblurTrack = this._keyBinder.bindUnblurTrack(
            (event, track) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.subtitleController.unblur(track);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindOpenStatistics = this._keyBinder.bindOpenStatistics(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                const command: VideoToExtensionCommand<OpenStatisticsMessage> = {
                    sender: 'asbplayer-video',
                    message: {
                        command: 'open-statistics',
                    },
                    src: context.registeredVideoSrc,
                };

                send(command);
            },
            () => false,
            true
        );

        this._unbindMarkHoveredToken = this._keyBinder.bindMarkHoveredToken(
            (event, tokenStatus) => {
                const res = context.hoveredToken.parse();
                if (!res) return;
                showTokenCollectionFeedback(res, tokenStatus, i18n.t);
                void ensureStoragePersisted();
                event.preventDefault();
                event.stopImmediatePropagation();
                void context.subtitleController.subtitleAnnotations.saveTokenLocal(
                    res.track,
                    res.token,
                    tokenStatus,
                    [],
                    ApplyStrategy.ADD
                );
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindToggleHoveredTokenIgnored = this._keyBinder.bindToggleHoveredTokenIgnored(
            (event) => {
                const res = context.hoveredToken.parse();
                if (!res) return;
                showTokenCollectionFeedback(res, null, i18n.t);
                void ensureStoragePersisted();
                event.preventDefault();
                event.stopImmediatePropagation();
                void context.subtitleController.subtitleAnnotations.saveTokenLocal(
                    res.track,
                    res.token,
                    null,
                    [TokenState.IGNORED],
                    ApplyStrategy.TOGGLE
                );
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindJumpToToken = this._keyBinder.bindJumpToToken(
            (event, target, forward) => {
                const subtitles = context.subtitleController.subtitles;
                const currentSelection = context.subtitleController.currentTokenSelectionLocation();
                const match = findAdjacentTokenJumpMatch(
                    subtitles,
                    target,
                    forward,
                    context.currentTimeMs,
                    context.seekableTracks,
                    currentSelection
                );
                asbTrace('annotations/navigation', 'Resolved streaming token jump', {
                    target,
                    forward,
                    timestampMs: context.currentTimeMs,
                    seekableTracks: context.seekableTracks,
                    currentSelection,
                    match: match ? { subtitleIndex: match.subtitleIndex, tokenStart: match.tokenStart } : null,
                });
                if (!match) return false;

                event.preventDefault();
                event.stopImmediatePropagation();
                void context.seek(match.subtitle.start);
                this._requestTokenSelection(context, match);
                return true;
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindToggleSubtitleTrackInList = this._keyBinder.bindToggleSubtitleTrackInList(
            (event, track) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                const command: VideoToExtensionCommand<ToggleSubtitlesInListFromVideoMessage> = {
                    sender: 'asbplayer-video',
                    message: {
                        command: 'toggleSubtitleTrackInList',
                        track: track,
                    },
                    src: context.registeredVideoSrc,
                };
                send(command);
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindOffsetToSubtitle = this._keyBinder.bindOffsetToSubtitle(
            (event, offset) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.subtitleOffsetChanged(offset, { notifyPlayer: true });
            },
            () => context.subtitleController.subtitles.length === 0,
            () => context.currentTimeMs,
            () => context.subtitleController.subtitles,
            () => context.seekableTracks,
            true
        );

        this._unbindAdjustOffset = this._keyBinder.bindAdjustOffset(
            (event, offset) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.subtitleOffsetChanged(offset, { notifyPlayer: true });
            },
            () => context.subtitleController.subtitles.length === 0,
            () => context.subtitleController.subtitles,
            true
        );

        this._unbindResetOffset = this._keyBinder.bindResetOffet(
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                context.subtitleOffsetChanged(0, { notifyPlayer: true });
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindAdjustPlaybackRate = this._keyBinder.bindAdjustPlaybackRate(
            (event, increase) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                context.adjustPlaybackRate(increase ? context.speedChangeStep : -context.speedChangeStep);
            },
            () => !context.synced,
            true
        );

        this._unbindAdjustSubtitlePositionOffset = this._keyBinder.bindAdjustSubtitlePositionOffset(
            (event, increase) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                const currentOffset = context.subtitleController.bottomSubtitlePositionOffset;
                const newOffset = currentOffset + (increase ? 20 : -20);

                context.settings
                    .set({ subtitlePositionOffset: newOffset })
                    .then(() => {
                        const settingsUpdatedCommand: VideoToExtensionCommand<SettingsUpdatedMessage> = {
                            sender: 'asbplayer-video',
                            message: {
                                command: 'settings-updated',
                            },
                            src: context.registeredVideoSrc,
                        };
                        send(settingsUpdatedCommand);
                    })
                    .catch((error) => asbError('key-bindings', error));
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._unbindAdjustTopSubtitlePositionOffset = this._keyBinder.bindAdjustTopSubtitlePositionOffset(
            (event, increase) => {
                event.preventDefault();
                event.stopImmediatePropagation();

                const currentOffset = context.subtitleController.topSubtitlePositionOffset;

                const newOffset = currentOffset + (increase ? 20 : -20);

                context.settings
                    .set({ topSubtitlePositionOffset: newOffset })
                    .then(() => {
                        const settingsUpdatedCommand: VideoToExtensionCommand<SettingsUpdatedMessage> = {
                            sender: 'asbplayer-video',
                            message: {
                                command: 'settings-updated',
                            },
                            src: context.registeredVideoSrc,
                        };
                        send(settingsUpdatedCommand);
                    })
                    .catch((error) => asbError('key-bindings', error));
            },
            () => context.subtitleController.subtitles.length === 0,
            true
        );

        this._bound = true;
    }

    unbind() {
        this._unbindCopyCurrentSubtitle?.();
        this._unbindCopyCurrentSubtitle = undefined;

        if (this._unbindPlay) {
            this._unbindPlay();
            this._unbindPlay = false;
        }

        if (this._unbindAutoPause) {
            this._unbindAutoPause();
            this._unbindAutoPause = false;
        }

        if (this._unbindCondensedPlayback) {
            this._unbindCondensedPlayback();
            this._unbindCondensedPlayback = false;
        }

        if (this._unbindFastForwardPlayback) {
            this._unbindFastForwardPlayback();
            this._unbindFastForwardPlayback = false;
        }

        if (this._unbindSeekToSubtitle) {
            this._unbindSeekToSubtitle();
            this._unbindSeekToSubtitle = false;
        }

        if (this._unbindSeekToBeginningOfCurrentSubtitle) {
            this._unbindSeekToBeginningOfCurrentSubtitle();
            this._unbindSeekToBeginningOfCurrentSubtitle = false;
        }

        if (this._unbindSeekBackwardOrForward) {
            this._unbindSeekBackwardOrForward();
            this._unbindSeekBackwardOrForward = false;
        }

        if (this._unbindToggleSubtitles) {
            this._unbindToggleSubtitles();
            this._unbindToggleSubtitles = false;
        }

        if (this._unbindToggleSubtitleTrackInVideo) {
            this._unbindToggleSubtitleTrackInVideo();
            this._unbindToggleSubtitleTrackInVideo = false;
        }

        if (this._unbindToggleSubtitleTrackInList) {
            this._unbindToggleSubtitleTrackInList();
            this._unbindToggleSubtitleTrackInList = false;
        }

        if (this._unbindUnblurTrack) {
            this._unbindUnblurTrack();
            this._unbindUnblurTrack = false;
        }

        if (this._unbindOffsetToSubtitle) {
            this._unbindOffsetToSubtitle();
            this._unbindOffsetToSubtitle = false;
        }

        if (this._unbindAdjustOffset) {
            this._unbindAdjustOffset();
            this._unbindAdjustOffset = false;
        }

        if (this._unbindResetOffset) {
            this._unbindResetOffset();
            this._unbindResetOffset = false;
        }

        this._unbindRecipes?.();
        this._unbindRecipes = undefined;

        if (this._unbindToggleRepeat) {
            this._unbindToggleRepeat();
            this._unbindToggleRepeat = false;
        }

        if (this._unbindCycleAutoPauseResumeMode) {
            this._unbindCycleAutoPauseResumeMode();
            this._unbindCycleAutoPauseResumeMode = false;
        }

        if (this._unbindToggleSubtitleVisibility) {
            this._unbindToggleSubtitleVisibility();
            this._unbindToggleSubtitleVisibility = false;
        }

        if (this._unbindAdjustPlaybackRate) {
            this._unbindAdjustPlaybackRate();
            this._unbindAdjustPlaybackRate = false;
        }

        if (this._unbindAdjustSubtitlePositionOffset) {
            this._unbindAdjustSubtitlePositionOffset();
            this._unbindAdjustSubtitlePositionOffset = false;
        }

        if (this._unbindAdjustTopSubtitlePositionOffset) {
            this._unbindAdjustTopSubtitlePositionOffset();
            this._unbindAdjustTopSubtitlePositionOffset = false;
        }

        if (this._unbindOpenStatistics) {
            this._unbindOpenStatistics();
            this._unbindOpenStatistics = false;
        }

        if (this._unbindMarkHoveredToken) {
            this._unbindMarkHoveredToken();
            this._unbindMarkHoveredToken = false;
        }

        if (this._unbindToggleHoveredTokenIgnored) {
            this._unbindToggleHoveredTokenIgnored();
            this._unbindToggleHoveredTokenIgnored = false;
        }

        if (this._unbindJumpToToken) {
            this._unbindJumpToToken();
            this._unbindJumpToToken = false;
        }

        this._cancelTokenSelectionRetry?.();
        this._cancelTokenSelectionRetry = undefined;

        this._bound = false;
    }

    private _requestTokenSelection(context: Binding, target: TokenSelectionLocation) {
        this._cancelTokenSelectionRetry?.();
        const maxAttempts = 60;
        let attempts = 0;
        asbTrace('annotations/selection', 'Requested streaming token selection', {
            subtitleIndex: target.subtitleIndex,
            tokenStart: target.tokenStart,
            maxAttempts,
        });
        this._cancelTokenSelectionRetry = retryWithAnimationFrame(
            () => {
                attempts++;
                const selected = context.subtitleController.selectToken(target, { focusContainer: false });
                if (selected || attempts >= maxAttempts) {
                    asbTrace(
                        'annotations/selection',
                        selected ? 'Selected streaming token' : 'Streaming token selection retry limit reached',
                        { subtitleIndex: target.subtitleIndex, tokenStart: target.tokenStart, attempts }
                    );
                }
                return selected;
            },
            maxAttempts,
            { runImmediately: true }
        );
    }
}
