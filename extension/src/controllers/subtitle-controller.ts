import type { SubtitleSourceState } from '@project/common/subtitle-reader/subtitle-stream';
import { diffCues, sameSubtitleAppearance, subtitleKey } from '@project/common/subtitle-reader/subtitle-stream';
import type {
    CopyToClipboardMessage,
    OffsetFromVideoMessage,
    SubtitlesUpdatedFromVideoMessage,
    SubtitleModel,
    VideoToExtensionCommand,
    Fetcher,
    HttpPostMessage,
    IndexedSubtitleModel,
    PlaybackState,
} from '@project/common';
import { SubtitleHtml } from '@project/common';
import { asbError } from '@project/common/util/log';
import type {
    AutoCopyableTracks,
    DictionaryTrack,
    SettingsProvider,
    SubtitleAlignment,
    SubtitlesWidthUnit,
    SubtitleSettings,
    TextSubtitleSettings,
} from '@project/common/settings';
import {
    allTextSubtitleSettings,
    calculateAutoCopyableTracksValue,
    isTrackAutoCopyable,
    tokenAnnotationStyleValues,
} from '@project/common/settings';
import type { SubtitleCollectionOptions } from '@project/common/subtitle-collection';
import {
    ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS,
    ASB_SUBTITLE_CONTAINER_TOP_CLASS,
    ASB_SUBTITLE_INDEX_ATTRIBUTE,
    ASB_PLAYBACK_PAUSED_CLASS,
    renderRichTextOntoSubtitles,
    SubtitleAnnotations,
} from '@project/common/annotations';
import { registerSubtitleCopyScope } from '@project/common/annotations/dom-native-copy';
import { bindNativeTokenSelection } from '@project/common/annotations/dom-native-selection';
import {
    clearAutoPauseTokenSelectionInRoot,
    clearTokenSelectionInRoot,
    currentTokenSelectionLocation,
    restorableTokenSelectionInRoot,
    selectTokenInRoot,
} from '@project/common/annotations/dom-token-selection';
import type {
    RestorableTokenSelection,
    SelectTokenInRootOptions,
} from '@project/common/annotations/dom-token-selection';
import type { TokenSelectionLocation } from '@project/common/annotations/token-navigation';
import {
    arrayEquals,
    computeStyleString,
    copySubtitleText,
    enabledSubtitlesInDisplayOrder,
    formatAsSignedMs,
    imageSubtitleHtml,
    mapSubtitlesForDisplay,
    surroundingSubtitles,
} from '@project/common/util';
import i18n from 'i18next';
import type { ElementOverlay, ElementOverlayParams, KeyedHtml } from '@project/extension/src/services/element-overlay';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { v4 as uuidv4 } from 'uuid';
import type { DictionaryProvider } from '@project/common/dictionary-db';
import type Binding from '@/services/binding';

const BOUNDING_BOX_PADDING = 25;

const _intersects = (clientX: number, clientY: number, element: HTMLElement): boolean => {
    const rect = element.getBoundingClientRect();
    return (
        clientX >= rect.x - BOUNDING_BOX_PADDING &&
        clientX <= rect.x + rect.width + BOUNDING_BOX_PADDING &&
        clientY >= rect.y - BOUNDING_BOX_PADDING &&
        clientY <= rect.y + rect.height + BOUNDING_BOX_PADDING
    );
};

const _intersectsVisibleChild = (clientX: number, clientY: number, element: HTMLElement): boolean => {
    return [...element.children].some(
        (child) =>
            child instanceof HTMLDivElement &&
            child.style.visibility !== 'hidden' &&
            _intersects(clientX, clientY, child)
    );
};

class VideoFetcher implements Fetcher {
    private readonly videoSrcCB: () => string;

    constructor(videoSrcCB: () => string) {
        this.videoSrcCB = videoSrcCB;
    }

    fetch(url: string, body: any) {
        const httpPostCommand: VideoToExtensionCommand<HttpPostMessage> = {
            sender: 'asbplayer-video',
            message: {
                command: 'http-post',
                url,
                body,
                messageId: uuidv4(),
            },
            src: this.videoSrcCB(),
        };
        return browser.runtime.sendMessage(httpPostCommand);
    }
}

export default class SubtitleController {
    private readonly context: Binding;
    private readonly dictionary: DictionaryProvider;
    private readonly settings: SettingsProvider;

    private showingSubtitles?: IndexedSubtitleModel[];
    private invisibleSubtitles?: IndexedSubtitleModel[];
    private timelineShowingSubtitles: readonly IndexedSubtitleModel[] = [];
    private timelineInvisibleSubtitles: readonly IndexedSubtitleModel[] = [];
    private subtitleSources: readonly SubtitleSourceState[] = [];
    private lastOffsetChangeTimestamp: number;
    private showingOffset?: number;
    private loadedMessageHideTimeout?: ReturnType<typeof setTimeout>;
    private offsetHideTimeout?: ReturnType<typeof setTimeout>;
    private showingLoadedMessage: boolean;
    private subtitleSettings?: SubtitleSettings;
    private subtitleStyles?: string[];
    private subtitleClasses?: string[];
    private notificationElementOverlayHideTimeout?: ReturnType<typeof setTimeout>;
    subtitleAnnotations: SubtitleAnnotations;
    private bottomSubtitlesElementOverlay: ElementOverlay;
    private topSubtitlesElementOverlay: ElementOverlay;
    private notificationElementOverlay: ElementOverlay;
    private shouldRenderBottomOverlay: boolean;
    private shouldRenderTopOverlay: boolean;
    private subtitleTrackAlignments: { [key: number]: SubtitleAlignment | undefined };
    private unblurredSubtitleTracks: { [key: number]: boolean | undefined };
    disabledSubtitleTracks: { [key: number]: boolean | undefined };
    subtitleFileNames?: string[];
    _forceHideSubtitles: boolean;
    _displaySubtitles: boolean;
    surroundingSubtitlesCountRadius: number;
    surroundingSubtitlesTimeRadius: number;
    autoCopyCurrentSubtitle: boolean;
    autoCopyableTracks: AutoCopyableTracks = calculateAutoCopyableTracksValue([0]);
    convertNetflixRuby: boolean;
    subtitleHtml: SubtitleHtml;
    refreshCurrentSubtitle: boolean;
    _preCacheDom;
    dictionaryTrackSettings?: DictionaryTrack[];
    private adaptiveWordVisibilityEnabled = true;
    private playbackPaused = false;
    private _removeNativeTokenSelection?: () => void;
    onOffsetChange?: (offset: number, previousOffset: number) => Promise<void>;
    onMouseOver?: (event: MouseEvent) => void;
    onMouseOut?: (event: MouseEvent) => void;

    constructor(context: Binding, dictionary: DictionaryProvider, settings: SettingsProvider) {
        this.context = context;
        this.dictionary = dictionary;
        this.settings = settings;
        this._preCacheDom = false;
        this.showingSubtitles = [];
        this.shouldRenderBottomOverlay = true;
        this.shouldRenderTopOverlay = false;
        this.unblurredSubtitleTracks = {};
        this.disabledSubtitleTracks = {};
        this.subtitleTrackAlignments = { 0: 'bottom' };
        this._forceHideSubtitles = false;
        this._displaySubtitles = true;
        this.lastOffsetChangeTimestamp = 0;
        this.showingOffset = undefined;
        this.surroundingSubtitlesCountRadius = 1;
        this.surroundingSubtitlesTimeRadius = 5000;
        this.showingLoadedMessage = false;
        this.autoCopyCurrentSubtitle = false;
        this.convertNetflixRuby = false;
        this.subtitleHtml = SubtitleHtml.remove;
        this.refreshCurrentSubtitle = false;
        const { subtitlesElementOverlay, topSubtitlesElementOverlay, notificationElementOverlay } = this._overlays();
        this.bottomSubtitlesElementOverlay = subtitlesElementOverlay;
        this.topSubtitlesElementOverlay = topSubtitlesElementOverlay;
        this.notificationElementOverlay = notificationElementOverlay;
        const subtitleCollectionOptions: SubtitleCollectionOptions = {
            showingCheckRadiusMs: 150,
            returnLastShown: true,
            returnNextToShow: true,
        };
        this.subtitleAnnotations = new SubtitleAnnotations(
            this.dictionary,
            this.settings,
            subtitleCollectionOptions,
            this.context.registeredVideoSrc,
            (updatedSubtitles) => this._subtitleAnnotationsUpdated(updatedSubtitles),
            () => this.context.currentTimeMs,
            new VideoFetcher(() => this.context.registeredVideoSrc)
        );
    }

    get subtitles() {
        return this.subtitleAnnotations.subtitles;
    }

    setSourceSubtitles(subtitles: IndexedSubtitleModel[], sources: readonly SubtitleSourceState[]): void {
        this.subtitleSources = sources;
        const previous = this.subtitles;
        this.subtitleAnnotations.setSubtitles(subtitles, sources);
        const diff = diffCues(previous, this.subtitles, sameSubtitleAppearance);
        for (const overlay of [this.bottomSubtitlesElementOverlay, this.topSubtitlesElementOverlay]) {
            if (!(overlay instanceof CachingElementOverlay)) continue;
            for (const key of diff.removedKeys) overlay.removeCachedHtml(key);
        }
        const cacheCue = (cue: IndexedSubtitleModel) => {
            const overlay =
                this._getSubtitleTrackAlignment(cue.track) === 'bottom'
                    ? this.bottomSubtitlesElementOverlay
                    : this.topSubtitlesElementOverlay;
            if (overlay instanceof CachingElementOverlay) {
                overlay.cacheHtml(subtitleKey(cue), this._buildSubtitlesHtml([cue])[0].html());
            }
        };
        for (const cue of diff.added) cacheCue(cue);
        for (const { next } of diff.changed) cacheCue(next);
        for (const { previous, next } of diff.retained) {
            if (previous.index === next.index) continue;
            const overlay =
                this._getSubtitleTrackAlignment(next.track) === 'bottom'
                    ? this.bottomSubtitlesElementOverlay
                    : this.topSubtitlesElementOverlay;
            if (!(overlay instanceof CachingElementOverlay)) continue;
            for (const element of overlay
                .cachedHtmlElement(subtitleKey(next))
                ?.querySelectorAll(`[${ASB_SUBTITLE_INDEX_ATTRIBUTE}]`) ?? []) {
                element.setAttribute(ASB_SUBTITLE_INDEX_ATTRIBUTE, String(next.index));
            }
        }
        this.refreshCurrentSubtitle = true;
        if (this.subtitles.length > 0) {
            this._bindNativeTokenSelection();
        } else {
            this._unbindNativeTokenSelection();
        }
    }

    set subtitles(subtitles) {
        this.subtitleSources = [];
        this.subtitleAnnotations.setSubtitles(subtitles, []);
        if (this.subtitles.length > 0) {
            this._bindNativeTokenSelection();
        } else {
            this._unbindNativeTokenSelection();
        }
    }

    currentTokenSelectionLocation(): TokenSelectionLocation | undefined {
        for (const root of this._tokenSelectionRoots()) {
            const location = currentTokenSelectionLocation(this.subtitles, root);
            if (location) return location;
        }
    }

    selectToken(location: TokenSelectionLocation, options?: SelectTokenInRootOptions): boolean {
        const roots = this._tokenSelectionRoots();
        if (options?.onlyIfUnselected && roots.some((root) => restorableTokenSelectionInRoot(root))) {
            return true;
        }
        for (const root of roots) {
            if (!selectTokenInRoot(root, location, options)) continue;
            for (const otherRoot of roots) {
                if (otherRoot !== root) clearTokenSelectionInRoot(otherRoot);
            }
            return true;
        }
        return false;
    }

    setAdaptiveWordVisibilityEnabled(enabled: boolean): void {
        if (this.adaptiveWordVisibilityEnabled === enabled) return;
        this.adaptiveWordVisibilityEnabled = enabled;
        this.cacheHtml();
        this.refreshCurrentSubtitle = true;
        this.refreshShowingSubtitles();
    }

    clearAutoPauseTokenSelection(): void {
        for (const root of this._tokenSelectionRoots()) clearAutoPauseTokenSelectionInRoot(root);
    }

    setPlaybackPaused(paused: boolean): void {
        if (this.playbackPaused === paused) return;
        this.playbackPaused = paused;
        this.bottomSubtitlesElementOverlay.refresh();
        this.topSubtitlesElementOverlay.refresh();
    }

    private _restorableTokenSelection(): RestorableTokenSelection | undefined {
        for (const root of this._tokenSelectionRoots()) {
            const selection = restorableTokenSelectionInRoot(root);
            if (selection) return selection;
        }
    }

    private _tokenSelectionRoots(): HTMLElement[] {
        return [this.bottomSubtitlesElementOverlay.containerElement, this.topSubtitlesElementOverlay.containerElement]
            .filter((root): root is HTMLElement => root !== undefined)
            .filter((root, index, roots) => roots.indexOf(root) === index);
    }

    reset() {
        this.subtitles = [];
        this.subtitleFileNames = undefined;
        this.timelineShowingSubtitles = [];
        this.timelineInvisibleSubtitles = [];
        this.showingSubtitles = undefined;
        this.invisibleSubtitles = undefined;
        this.showingLoadedMessage = false;
        if (this.loadedMessageHideTimeout) clearTimeout(this.loadedMessageHideTimeout);
        this.loadedMessageHideTimeout = undefined;
        this.cacheHtml();
        this.subtitleAnnotations.reset();
        this.bottomSubtitlesElementOverlay.hide();
        this.topSubtitlesElementOverlay.hide();
    }

    cacheHtml() {
        const bottomOverlay = this.bottomSubtitlesElementOverlay;
        const topOverlay = this.topSubtitlesElementOverlay;

        if (bottomOverlay instanceof CachingElementOverlay) bottomOverlay.uncacheHtml();
        if (topOverlay instanceof CachingElementOverlay) topOverlay.uncacheHtml();

        const bottomSubtitles = this.subtitles.filter(
            (subtitle) => this._getSubtitleTrackAlignment(subtitle.track) === 'bottom'
        );
        const topSubtitles = this.subtitles.filter(
            (subtitle) => this._getSubtitleTrackAlignment(subtitle.track) === 'top'
        );

        if (this.shouldRenderBottomOverlay && bottomOverlay instanceof CachingElementOverlay) {
            for (const html of this._buildSubtitlesHtml(bottomSubtitles)) {
                bottomOverlay.cacheHtml(html.key, html.html());
            }
        }
        if (this.shouldRenderTopOverlay && topOverlay instanceof CachingElementOverlay) {
            for (const html of this._buildSubtitlesHtml(topSubtitles)) {
                topOverlay.cacheHtml(html.key, html.html());
            }
        }
    }

    get bottomSubtitlePositionOffset(): number {
        return this.bottomSubtitlesElementOverlay.contentPositionOffset;
    }

    set bottomSubtitlePositionOffset(value: number) {
        this.bottomSubtitlesElementOverlay.contentPositionOffset = value;
    }

    get topSubtitlePositionOffset(): number {
        return this.topSubtitlesElementOverlay.contentPositionOffset;
    }

    set topSubtitlePositionOffset(value: number) {
        this.topSubtitlesElementOverlay.contentPositionOffset = value;
    }

    setSubtitlesWidth(value: number, unit: SubtitlesWidthUnit) {
        for (const overlay of [this.bottomSubtitlesElementOverlay, this.topSubtitlesElementOverlay]) {
            overlay.contentWidth = value;
            overlay.contentWidthUnit = unit;
        }
    }

    setSubtitleSettings(newSubtitleSettings: SubtitleSettings) {
        const imageScaleChanged =
            this.subtitleSettings?.imageBasedSubtitleScaleFactor !== newSubtitleSettings.imageBasedSubtitleScaleFactor;
        this.subtitleSettings = newSubtitleSettings;
        const styles = this._computeStyles(newSubtitleSettings);
        const classes = this._computeClasses(newSubtitleSettings);
        const textAppearanceChanged =
            this.subtitleStyles === undefined ||
            !arrayEquals(styles, this.subtitleStyles, (a, b) => a === b) ||
            this.subtitleClasses === undefined ||
            !arrayEquals(classes, this.subtitleClasses, (a, b) => a === b);
        if (textAppearanceChanged || imageScaleChanged) {
            this.subtitleStyles = styles;
            this.subtitleClasses = classes;
            this.cacheHtml();
        }

        const newAlignments = allTextSubtitleSettings(newSubtitleSettings).map((s) => s.subtitleAlignment);
        const alignmentChanged = !arrayEquals(
            newAlignments,
            Object.values(this.subtitleTrackAlignments),
            (a, b) => a === b
        );
        if (alignmentChanged) {
            this.subtitleTrackAlignments = newAlignments;
            this.shouldRenderBottomOverlay = Object.values(this.subtitleTrackAlignments).includes('bottom');
            this.shouldRenderTopOverlay = Object.values(this.subtitleTrackAlignments).includes('top');
            const { subtitleOverlayParams, topSubtitleOverlayParams, notificationOverlayParams } =
                this._elementOverlayParams();
            this._applyElementOverlayParams(this.bottomSubtitlesElementOverlay, subtitleOverlayParams);
            this._applyElementOverlayParams(this.topSubtitlesElementOverlay, topSubtitleOverlayParams);
            this._applyElementOverlayParams(this.notificationElementOverlay, notificationOverlayParams);
            this.bottomSubtitlesElementOverlay.hide();
            this.topSubtitlesElementOverlay.hide();
            this.notificationElementOverlay.hide();
            this.cacheHtml();
        }

        this.unblurredSubtitleTracks = {};
        if (textAppearanceChanged || imageScaleChanged || alignmentChanged) {
            this.refreshCurrentSubtitle = true;
            this.refreshShowingSubtitles();
        }
    }

    private _computeStyles(settings: SubtitleSettings) {
        return allTextSubtitleSettings(settings).map((s, track) => {
            const dt = this.dictionaryTrackSettings?.[track];
            const annotationStyleValues = tokenAnnotationStyleValues(dt?.dictionaryTokenAnnotationConfig.video);
            return computeStyleString(s, annotationStyleValues);
        });
    }

    private _computeClasses(settings: SubtitleSettings) {
        return allTextSubtitleSettings(settings).map((s) => this._computeClassesForTrack(s));
    }

    private _computeClassesForTrack(settings: TextSubtitleSettings) {
        return settings.subtitleBlur ? 'asbplayer-subtitles-blurred' : '';
    }

    private _getSubtitleTrackAlignment(trackIndex: number) {
        return this.subtitleTrackAlignments[trackIndex] || this.subtitleTrackAlignments[0];
    }

    private _applyElementOverlayParams(overlay: ElementOverlay, params: ElementOverlayParams) {
        overlay.offsetAnchor = params.offsetAnchor;
        overlay.fullscreenContainerClassName = params.fullscreenContainerClassName;
        overlay.fullscreenContentClassName = params.fullscreenContentClassName;
        overlay.nonFullscreenContainerClassName = params.nonFullscreenContainerClassName;
        overlay.nonFullscreenContentClassName = params.nonFullscreenContentClassName;
    }

    set displaySubtitles(displaySubtitles: boolean) {
        this._displaySubtitles = displaySubtitles;
        this.showingSubtitles = undefined;
        this.refreshShowingSubtitles();
    }

    set forceHideSubtitles(forceHideSubtitles: boolean) {
        this._forceHideSubtitles = forceHideSubtitles;
        this.showingSubtitles = undefined;
        this.refreshShowingSubtitles();
    }

    private _overlays() {
        const { subtitleOverlayParams, topSubtitleOverlayParams, notificationOverlayParams } =
            this._elementOverlayParams();

        return {
            subtitlesElementOverlay: new CachingElementOverlay(subtitleOverlayParams),
            topSubtitlesElementOverlay: new CachingElementOverlay(topSubtitleOverlayParams),
            notificationElementOverlay: new CachingElementOverlay(notificationOverlayParams),
        };
    }

    private _elementOverlayParams() {
        const configureSubtitleContainer = (container: HTMLElement) => {
            registerSubtitleCopyScope(container, `[${ASB_SUBTITLE_INDEX_ATTRIBUTE}]`);
            container.classList.toggle(ASB_PLAYBACK_PAUSED_CLASS, this.playbackPaused);
        };
        const subtitleOverlayParams: ElementOverlayParams = {
            targetElement: this.context.video,
            nonFullscreenContainerClassName: ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS,
            nonFullscreenContentClassName: 'asbplayer-subtitles',
            fullscreenContainerClassName: ASB_SUBTITLE_CONTAINER_BOTTOM_CLASS,
            fullscreenContentClassName: 'asbplayer-fullscreen-subtitles',
            offsetAnchor: OffsetAnchor.bottom,
            contentWidth: -1,
            onContainerStyles: configureSubtitleContainer,
            onMouseOver: (event: MouseEvent) => this.onMouseOver?.(event),
            onMouseOut: (event: MouseEvent) => this.onMouseOut?.(event),
        };
        const topSubtitleOverlayParams: ElementOverlayParams = {
            targetElement: this.context.video,
            nonFullscreenContainerClassName: ASB_SUBTITLE_CONTAINER_TOP_CLASS,
            nonFullscreenContentClassName: 'asbplayer-subtitles',
            fullscreenContainerClassName: ASB_SUBTITLE_CONTAINER_TOP_CLASS,
            fullscreenContentClassName: 'asbplayer-fullscreen-subtitles',
            offsetAnchor: OffsetAnchor.top,
            contentWidth: -1,
            onContainerStyles: configureSubtitleContainer,
            onMouseOver: (event: MouseEvent) => this.onMouseOver?.(event),
            onMouseOut: (event: MouseEvent) => this.onMouseOut?.(event),
        };
        const notificationOverlayParams: ElementOverlayParams =
            this._getSubtitleTrackAlignment(0) === 'bottom'
                ? {
                      targetElement: this.context.video,
                      nonFullscreenContainerClassName: 'asbplayer-notification-container-top',
                      nonFullscreenContentClassName: 'asbplayer-notification',
                      fullscreenContainerClassName: 'asbplayer-notification-container-top',
                      fullscreenContentClassName: 'asbplayer-notification',
                      offsetAnchor: OffsetAnchor.top,
                      contentWidth: -1,
                      onMouseOver: (event: MouseEvent) => this.onMouseOver?.(event),
                      onMouseOut: (event: MouseEvent) => this.onMouseOut?.(event),
                  }
                : {
                      targetElement: this.context.video,
                      nonFullscreenContainerClassName: 'asbplayer-notification-container-bottom',
                      nonFullscreenContentClassName: 'asbplayer-notification',
                      fullscreenContainerClassName: 'asbplayer-notification-container-bottom',
                      fullscreenContentClassName: 'asbplayer-notification',
                      offsetAnchor: OffsetAnchor.bottom,
                      contentWidth: -1,
                      onMouseOver: (event: MouseEvent) => this.onMouseOver?.(event),
                      onMouseOut: (event: MouseEvent) => this.onMouseOut?.(event),
                  };

        return { subtitleOverlayParams, topSubtitleOverlayParams, notificationOverlayParams };
    }

    private _subtitleAnnotationsUpdated(updatedSubtitles: readonly IndexedSubtitleModel[]): void {
        const tokenSelection = this._restorableTokenSelection();
        if (updatedSubtitles.length) {
            const htmls = this._buildSubtitlesHtml(updatedSubtitles);
            for (const [index, updatedSubtitle] of updatedSubtitles.entries()) {
                const html = htmls[index];
                if (this._getSubtitleTrackAlignment(updatedSubtitle.track) === 'bottom') {
                    if (
                        this.shouldRenderBottomOverlay &&
                        this.bottomSubtitlesElementOverlay instanceof CachingElementOverlay
                    ) {
                        this.bottomSubtitlesElementOverlay.cacheHtml(html.key, html.html());
                    }
                } else if (
                    this.shouldRenderTopOverlay &&
                    this.topSubtitlesElementOverlay instanceof CachingElementOverlay
                ) {
                    this.topSubtitlesElementOverlay.cacheHtml(html.key, html.html());
                }
                if (
                    this.showingSubtitles?.some((s) => s.index === updatedSubtitle.index) ||
                    this.invisibleSubtitles?.some((s) => s.index === updatedSubtitle.index)
                ) {
                    this.refreshCurrentSubtitle = true;
                }
            }
            this.context.subtitlesChanged({ timingChanged: false });
        }
        const command: VideoToExtensionCommand<SubtitlesUpdatedFromVideoMessage> = {
            sender: 'asbplayer-video',
            message: {
                command: 'subtitlesUpdated',
                updatedSubtitles,
            },
            src: this.context.registeredVideoSrc,
        };
        void browser.runtime.sendMessage(command);
        if (this.refreshCurrentSubtitle) this.refreshShowingSubtitles();
        if (tokenSelection) {
            this.selectToken(tokenSelection.location, { ...tokenSelection.options, focusContainer: false });
        }
    }

    private _nativeSelectionShadowRoots(): ShadowRoot[] {
        const roots: ShadowRoot[] = [];
        for (const container of this._tokenSelectionRoots()) {
            const root = container.getRootNode();
            if (root instanceof ShadowRoot && !roots.includes(root)) roots.push(root);
        }
        return roots;
    }

    private _bindNativeTokenSelection(): void {
        if (this._removeNativeTokenSelection) return;
        this._removeNativeTokenSelection = bindNativeTokenSelection(this.context.video.ownerDocument, () =>
            this._nativeSelectionShadowRoots()
        );
    }

    private _unbindNativeTokenSelection(): void {
        this._removeNativeTokenSelection?.();
        this._removeNativeTokenSelection = undefined;
    }

    bind() {
        this.subtitleAnnotations.bind();
    }

    playbackStateChanged(state: PlaybackState): void {
        const hiddenSubtitleIndexes = state.hiddenSubtitleIndexes ?? [];
        this.timelineShowingSubtitles = state.showingSubtitleIndexes
            .filter((index) => !hiddenSubtitleIndexes.includes(index))
            .map((index) => this.subtitles[index])
            .filter((subtitle): subtitle is IndexedSubtitleModel => subtitle !== undefined);
        this.timelineInvisibleSubtitles = (state.invisibleSubtitleIndexes ?? [])
            .filter((index) => !hiddenSubtitleIndexes.includes(index))
            .map((index) => this.subtitles[index])
            .filter((subtitle): subtitle is IndexedSubtitleModel => subtitle !== undefined);
        this.refreshShowingSubtitles();
    }

    refreshShowingSubtitles(): void {
        if (this.showingLoadedMessage) return;

        const showingSubtitles = enabledSubtitlesInDisplayOrder(
            this.timelineShowingSubtitles,
            this.disabledSubtitleTracks
        );
        const invisibleSubtitles = enabledSubtitlesInDisplayOrder(
            this.timelineInvisibleSubtitles,
            this.disabledSubtitleTracks
        );
        const showingSubtitlesAreNew =
            this.showingSubtitles === undefined ||
            !arrayEquals(showingSubtitles, this.showingSubtitles, (left, right) => left.index === right.index);
        const invisibleSubtitlesAreNew =
            this.invisibleSubtitles === undefined ||
            !arrayEquals(invisibleSubtitles, this.invisibleSubtitles, (left, right) => left.index === right.index);
        const subtitlesAreNew = showingSubtitlesAreNew || invisibleSubtitlesAreNew;

        if (showingSubtitlesAreNew) {
            this.showingSubtitles = showingSubtitles;
            this._autoCopyToClipboard(showingSubtitles);
        }
        if (invisibleSubtitlesAreNew) this.invisibleSubtitles = invisibleSubtitles;

        const showOffset = this.lastOffsetChangeTimestamp > 0 && Date.now() - this.lastOffsetChangeTimestamp < 1000;
        const offset = showOffset ? this._computeOffset() : 0;
        const shouldRenderOffset =
            (showOffset && offset !== this.showingOffset) || (!showOffset && this.showingOffset !== undefined);

        if ((!showOffset && !this._displaySubtitles) || this._forceHideSubtitles) {
            this.bottomSubtitlesElementOverlay.hide();
            this.topSubtitlesElementOverlay.hide();
            return;
        }
        if (!subtitlesAreNew && !shouldRenderOffset && !this.refreshCurrentSubtitle) return;

        const tokenSelection = this._restorableTokenSelection();

        this.refreshCurrentSubtitle = false;
        this._resetUnblurState();
        if (this.shouldRenderBottomOverlay) {
            this._renderSubtitles(
                showingSubtitles.filter((subtitle) => this._getSubtitleTrackAlignment(subtitle.track) === 'bottom'),
                invisibleSubtitles.filter((subtitle) => this._getSubtitleTrackAlignment(subtitle.track) === 'bottom'),
                OffsetAnchor.bottom
            );
        }
        if (this.shouldRenderTopOverlay) {
            this._renderSubtitles(
                showingSubtitles.filter((subtitle) => this._getSubtitleTrackAlignment(subtitle.track) === 'top'),
                invisibleSubtitles.filter((subtitle) => this._getSubtitleTrackAlignment(subtitle.track) === 'top'),
                OffsetAnchor.top
            );
        }

        if (showOffset) {
            this._appendSubtitlesHtml(this._buildTextHtml(this._formatOffset(offset)));
            this.showingOffset = offset;
        } else {
            this.showingOffset = undefined;
        }

        if (tokenSelection) {
            this.selectToken(tokenSelection.location, { ...tokenSelection.options, focusContainer: false });
        }
    }

    private _renderSubtitles(
        showingSubtitles: IndexedSubtitleModel[],
        invisibleSubtitles: IndexedSubtitleModel[],
        offset: OffsetAnchor
    ) {
        const showingHtml = this._buildSubtitlesHtml(showingSubtitles);
        const invisibleHtml = this._buildSubtitlesHtml(invisibleSubtitles);
        const html = mapSubtitlesForDisplay(showingSubtitles, invisibleSubtitles, (_, visible, sourceIndex) => ({
            ...(visible ? showingHtml[sourceIndex] : invisibleHtml[sourceIndex]),
            visible,
        }));
        if (offset == OffsetAnchor.top) {
            this._setSubtitlesHtml(this.topSubtitlesElementOverlay, html);
        } else {
            this._setSubtitlesHtml(this.bottomSubtitlesElementOverlay, html);
        }
    }

    private _resetUnblurState() {
        if (Object.keys(this.unblurredSubtitleTracks).length === 0) {
            return;
        }

        for (const element of [
            ...this.bottomSubtitlesElementOverlay.displayingElements(),
            ...this.topSubtitlesElementOverlay.displayingElements(),
        ]) {
            const track = Number(element.dataset.track);

            if (this.unblurredSubtitleTracks[track] === true) {
                element.classList.add('asbplayer-subtitles-blurred');
            }
        }

        this.unblurredSubtitleTracks = {};
    }

    private _autoCopyToClipboard(subtitles: SubtitleModel[]) {
        if (this.autoCopyCurrentSubtitle && subtitles.length > 0 && document.hasFocus()) {
            const text = subtitles
                .filter((s) => isTrackAutoCopyable(this.autoCopyableTracks, s.track))
                .map((s) => s.text)
                .filter((text) => text !== '')
                .join('\n');

            if (text) void this._writeTextToClipboard(text).catch((error) => asbError('video/clipboard', error));
        }
    }

    /** @returns whether non-empty subtitle text was copied. */
    copyCurrentSubtitle(): boolean {
        return copySubtitleText(
            enabledSubtitlesInDisplayOrder(this.timelineShowingSubtitles, this.disabledSubtitleTracks),
            (text) => this._writeTextToClipboard(text)
        );
    }

    private async _writeTextToClipboard(text: string) {
        const command: VideoToExtensionCommand<CopyToClipboardMessage> = {
            sender: 'asbplayer-video',
            message: {
                command: 'copy-to-clipboard',
                dataUrl: `data:text/plain,${encodeURIComponent(text)}`,
            },
            src: this.context.registeredVideoSrc,
        };

        await browser.runtime.sendMessage(command);
    }

    private _buildSubtitlesHtml(subtitles: readonly IndexedSubtitleModel[]) {
        const buffer = renderRichTextOntoSubtitles(subtitles, 'video', this.dictionaryTrackSettings, {
            adaptiveWordVisibilityEnabled: this.adaptiveWordVisibilityEnabled,
        });

        return subtitles.map((subtitle) => {
            const rendered = buffer.get(subtitle.index);
            return {
                html: () => {
                    if (subtitle.textImage) {
                        return imageSubtitleHtml(subtitle.textImage, {
                            scale: this.subtitleSettings?.imageBasedSubtitleScaleFactor ?? 1,
                            track: subtitle.track,
                            className: this._subtitleClasses(subtitle.track),
                        });
                    }
                    return this._buildTextHtml(subtitle.text, subtitle.track, rendered?.richText, subtitle.index);
                },
                key: subtitleKey(subtitle),
            };
        });
    }

    private _buildTextHtml(text: string, track?: number, richText?: string, subtitleIndex?: number) {
        const indexAttribute = subtitleIndex === undefined ? '' : ` ${ASB_SUBTITLE_INDEX_ATTRIBUTE}="${subtitleIndex}"`;
        return `<span data-track="${track ?? 0}"${indexAttribute} class="${this._subtitleClasses(
            track
        )}" style="${this._subtitleStyles(track)}">${richText ?? text}</span>`;
    }

    unbind() {
        this._unbindNativeTokenSelection();
        this.subtitleAnnotations.unbind();

        if (this.loadedMessageHideTimeout) clearTimeout(this.loadedMessageHideTimeout);
        this.loadedMessageHideTimeout = undefined;
        if (this.offsetHideTimeout) clearTimeout(this.offsetHideTimeout);
        this.offsetHideTimeout = undefined;

        if (this.notificationElementOverlayHideTimeout) {
            clearTimeout(this.notificationElementOverlayHideTimeout);
            this.notificationElementOverlayHideTimeout = undefined;
        }

        this.bottomSubtitlesElementOverlay.dispose();
        this.topSubtitlesElementOverlay.dispose();
        this.notificationElementOverlay.dispose();
        this.onOffsetChange = undefined;
        this.onMouseOver = undefined;
        this.onMouseOut = undefined;
    }

    refresh() {
        if (this.shouldRenderBottomOverlay) this.bottomSubtitlesElementOverlay.refresh();
        if (this.shouldRenderTopOverlay) this.topSubtitlesElementOverlay.refresh();
        this.notificationElementOverlay.refresh();
    }

    subtitleAtIndex(index: number): [IndexedSubtitleModel | null, SubtitleModel[] | null] {
        const subtitle = this.subtitles[index];
        if (!subtitle) return [null, null];
        return [
            subtitle,
            surroundingSubtitles(
                this.subtitles,
                index,
                this.surroundingSubtitlesCountRadius,
                this.surroundingSubtitlesTimeRadius
            ),
        ];
    }

    currentSubtitle(): [IndexedSubtitleModel | null, SubtitleModel[] | null] {
        const now = this.context.currentTimeMs;
        let index = null;

        for (let i = 0; i < this.subtitles.length; ++i) {
            const s = this.subtitles[i];

            if (
                now >= s.start &&
                now < s.end &&
                (typeof s.track === 'undefined' || !this.disabledSubtitleTracks[s.track])
            ) {
                index = i;
                break;
            }
        }

        if (index === null) return [null, null];
        return this.subtitleAtIndex(index);
    }

    unblur(track: number) {
        for (const element of [
            ...this.bottomSubtitlesElementOverlay.displayingElements(),
            ...this.topSubtitlesElementOverlay.displayingElements(),
        ]) {
            const elementTrack = Number(element.dataset.track);

            if (track === elementTrack && element.classList.contains('asbplayer-subtitles-blurred')) {
                this.unblurredSubtitleTracks[track] = true;
                element.classList.remove('asbplayer-subtitles-blurred');
            }
        }
    }

    offset(offset: number, skipNotifyPlayer = false) {
        if (!this.subtitles || this.subtitles.length === 0) {
            return;
        }

        const previousOffset = this._computeOffset();
        if (previousOffset === offset) return;

        this.subtitleAnnotations.setSubtitles(
            this.subtitles.map((s) => ({
                ...s,
                start: s.originalStart + offset,
                end: s.originalEnd + offset,
            })),
            this.subtitleSources
        );

        this.lastOffsetChangeTimestamp = Date.now();
        if (this.offsetHideTimeout) clearTimeout(this.offsetHideTimeout);
        this.offsetHideTimeout = setTimeout(() => {
            this.offsetHideTimeout = undefined;
            this.refreshShowingSubtitles();
        }, 1000);
        this.refreshShowingSubtitles();

        if (!skipNotifyPlayer) {
            const command: VideoToExtensionCommand<OffsetFromVideoMessage> = {
                sender: 'asbplayer-video',
                message: {
                    command: 'offset',
                    value: offset,
                },
                src: this.context.registeredVideoSrc,
            };

            void browser.runtime.sendMessage(command);
        }

        void this.onOffsetChange?.(offset, previousOffset);
    }

    private _computeOffset(): number {
        if (!this.subtitles || this.subtitles.length === 0) {
            return 0;
        }

        const s = this.subtitles[0];
        return s.start - s.originalStart;
    }

    private _formatOffset(offset: number): string {
        const roundedOffset = Math.floor(offset);
        return formatAsSignedMs(roundedOffset);
    }

    notification({
        replacements,
        locKey,
        text,
        autoHideDuration = 3000,
    }: {
        replacements?: { [key: string]: string };
        locKey?: string;
        text?: string;
        autoHideDuration?: number;
    }) {
        if (!text && !locKey) {
            return;
        }

        const notificationText = text ?? i18n.t(locKey!, replacements ?? {});
        this.notificationElementOverlay.setHtml([{ html: () => this._buildTextHtml(notificationText) }]);

        if (this.notificationElementOverlayHideTimeout) {
            clearTimeout(this.notificationElementOverlayHideTimeout);
        }

        this.notificationElementOverlayHideTimeout = setTimeout(() => {
            this.notificationElementOverlay.hide();
            this.notificationElementOverlayHideTimeout = undefined;
        }, autoHideDuration);
    }

    showLoadedMessage(nonEmptyTrackIndex: number[]) {
        if (!this.subtitleFileNames) {
            return;
        }

        let loadedMessage: string;

        const nonEmptySubtitleFileNames: string[] = this._nonEmptySubtitleNames(nonEmptyTrackIndex);

        if (nonEmptySubtitleFileNames.length === 0) {
            loadedMessage = this.subtitleFileNames[0];
        } else {
            loadedMessage = nonEmptySubtitleFileNames.join('<br>');
        }

        if (this.subtitles.length > 0) {
            const offset = this.subtitles[0].start - this.subtitles[0].originalStart;

            if (offset !== 0) {
                loadedMessage += `<br>${this._formatOffset(offset)}`;
            }
        }

        const overlay =
            this._getSubtitleTrackAlignment(0) === 'bottom'
                ? this.bottomSubtitlesElementOverlay
                : this.topSubtitlesElementOverlay;
        this._setSubtitlesHtml(overlay, [
            {
                html: () => {
                    return this._buildTextHtml(loadedMessage);
                },
            },
        ]);
        this.showingLoadedMessage = true;
        if (this.loadedMessageHideTimeout) clearTimeout(this.loadedMessageHideTimeout);
        this.loadedMessageHideTimeout = setTimeout(() => {
            this.loadedMessageHideTimeout = undefined;
            this.showingLoadedMessage = false;
            this.showingSubtitles = undefined;
            this.refreshShowingSubtitles();
        }, 1000);
    }

    private _nonEmptySubtitleNames(nonEmptyTrackIndex: number[]) {
        if (nonEmptyTrackIndex.length === 0) return [];

        const nonEmptySubtitleFileNames = [];
        for (let i = 0; i < nonEmptyTrackIndex.length; i++) {
            nonEmptySubtitleFileNames.push(this.subtitleFileNames![nonEmptyTrackIndex[i]]);
        }

        return nonEmptySubtitleFileNames;
    }

    private _setSubtitlesHtml(subtitlestOverlay: ElementOverlay, htmls: KeyedHtml[]) {
        subtitlestOverlay.setHtml(htmls);
    }

    private _appendSubtitlesHtml(html: string) {
        if (this.shouldRenderBottomOverlay) this.bottomSubtitlesElementOverlay.appendHtml(html);
        if (this.shouldRenderTopOverlay) this.topSubtitlesElementOverlay.appendHtml(html);
    }

    private _subtitleClasses(track?: number) {
        if (track === undefined || this.subtitleClasses === undefined) return '';
        return this.subtitleClasses[track] ?? this.subtitleClasses[0] ?? '';
    }

    private _subtitleStyles(track?: number) {
        if (this.subtitleStyles === undefined) {
            return '';
        }

        if (track === undefined) {
            return this.subtitleStyles[0] ?? '';
        }

        return this.subtitleStyles[track] ?? this.subtitleStyles[0] ?? '';
    }

    intersects(clientX: number, clientY: number): boolean {
        const bottomContainer = this.bottomSubtitlesElementOverlay.containerElement;

        if (bottomContainer !== undefined && _intersectsVisibleChild(clientX, clientY, bottomContainer)) {
            return true;
        }

        const topContainer = this.topSubtitlesElementOverlay.containerElement;

        if (topContainer !== undefined && _intersectsVisibleChild(clientX, clientY, topContainer)) {
            return true;
        }

        return false;
    }
}
