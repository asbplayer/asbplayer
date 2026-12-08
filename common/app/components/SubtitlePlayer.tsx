import { subtitleKey } from '@project/common/subtitle-reader/subtitle-stream';
import { settingsWithActiveRecipe } from '@project/common/settings/settings-recipes';
import type { ForwardedRef, ReactNode, Ref } from 'react';
import React, { useCallback, useEffect, useMemo, useState, useRef, useImperativeHandle } from 'react';
import { makeStyles } from '@mui/styles';
import type { Theme } from '@mui/material/styles';
import type {
    ContextProp,
    ItemProps,
    ListRange,
    ScrollerProps,
    TableBodyProps,
    TableComponents,
    TableProps,
    TableVirtuosoHandle,
} from 'react-virtuoso';
import { TableVirtuoso } from 'react-virtuoso';
import { useResize } from '@project/common/app/hooks/use-resize';
import type { ScreenLocation } from '@project/common/app/hooks/use-dragging';
import { useDragging } from '@project/common/app/hooks/use-dragging';
import { useMultiFingerHold } from '@project/common/app/hooks/use-multi-finger-hold';
import { useTranslation } from 'react-i18next';
import type {
    DisplaySubtitleModel,
    SubtitleModel,
    CopySubtitleWithAdditionalFieldsMessage,
    CardTextFieldValues,
    IndexedSubtitleModel,
    PlaybackState,
} from '@project/common';
import { PostMineAction } from '@project/common';
import type { AsbplayerSettings, DictionaryTrack, TokenAnnotationConfig, TokenStatus } from '@project/common/settings';
import {
    effectiveSubtitleListCustomization,
    SubtitleListTimestampDisplay,
    tokenAnnotationStyleValues,
} from '@project/common/settings';
import {
    surroundingSubtitles,
    mockSurroundingSubtitles,
    surroundingSubtitlesAroundInterval,
    extractText,
    copySubtitleText,
    enabledSubtitlesInDisplayOrder,
    setsEqual,
} from '@project/common/util';
import type { SubtitleCollection } from '@project/common/subtitle-collection';
import type { RichTextWindow, RenderedRichText, SubtitleAnnotations } from '@project/common/annotations';
import type { TokenJumpMatch, TokenSelectionLocation } from '@project/common/annotations/token-navigation';
import {
    renderRichTextWindow,
    emptyRichTextWindow,
    renderRichTextForSubtitle,
    ASB_SUBTITLE_COPY_CUE_ATTRIBUTE,
    ASB_SUBTITLE_INDEX_ATTRIBUTE,
    ASB_TOKEN_CONTAINER_CLASS,
} from '@project/common/annotations';
import type { KeyBinder } from '@project/common/key-binder';
import { useRecipeKeyBindings } from '@project/common/hooks/use-recipe-key-bindings';
import SubtitleTextImage from '@project/common/components/SubtitleTextImage';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import LabelOutlinedIcon from '@mui/icons-material/LabelOutlined';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import Tooltip from '@project/common/components/Tooltip';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import type Clock from '@project/common/playback/media/clock';
import type { MineSubtitleParams } from '@project/common/app/hooks/use-app-external-commands';
import { useSubtitleFind } from '@project/common/app/hooks/use-subtitle-find';
import { isMobile } from 'react-device-detect';
import type { ExtensionMessage } from '@project/common/app/services/chrome-extension';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import type {
    MineSubtitleCommand,
    ExternalCommandDispatcher,
    ForceCaptureKind,
} from '@project/common/external-commands';
import { localMediaId } from '@project/common/external-commands/media';
import { clampSubtitlePlayerWidth } from '@project/common/app/components/video-subtitle-split';
import { useTokenSelection } from '@project/common/app/hooks/use-token-selection';
import { ASB_TOKEN_ACTION_ATTRIBUTE } from '@project/common/annotations/dom-annotations';
import { useTouchSelectedToken } from '@project/common/app/hooks/use-touch-selected-token';
import TokenStatusMenu from '@project/common/components/TokenStatusMenu';
import '@project/common/app/components/subtitles.css';

let lastKnownWidth: number | undefined;
// Mobile needs this low so narrow remaining widths can still make videos flush with the display.
export const minSubtitlePlayerWidth = 150;
const calculateInitialWidth = () => lastKnownWidth ?? Math.max(350, 0.25 * window.innerWidth);

const lineIntersects = (a1: number, b1: number, a2: number, b2: number) => {
    if (a1 === a2 || b1 === b2) {
        return true;
    }

    if (a1 < a2) {
        return b1 >= a2;
    }

    return b2 >= a1;
};

const intersects = (startLocation: ScreenLocation, endLocation: ScreenLocation, element: HTMLElement) => {
    const selectionRect = {
        x: Math.min(startLocation.clientX, endLocation.clientX),
        y: Math.min(startLocation.clientY, endLocation.clientY),
        width: Math.abs(startLocation.clientX - endLocation.clientX),
        height: Math.abs(startLocation.clientY - endLocation.clientY),
    };
    const elementRect = element.getBoundingClientRect();
    return (
        lineIntersects(
            selectionRect.x,
            selectionRect.x + selectionRect.width,
            elementRect.x,
            elementRect.x + elementRect.width
        ) &&
        lineIntersects(
            selectionRect.y,
            selectionRect.y + selectionRect.height,
            elementRect.y,
            elementRect.y + elementRect.height
        )
    );
};

const maxTouchRowFallbackDistancePx = 24;

const rowIndexAtLocation = (scroller: HTMLElement, location: ScreenLocation, subtitleCount: number) => {
    let closestIndex: number | undefined;
    let closestDistance = maxTouchRowFallbackDistancePx;

    for (const row of scroller.querySelectorAll<HTMLElement>('tr[data-item-index]')) {
        const rowIndex = Number(row.getAttribute('data-item-index'));
        if (Number.isNaN(rowIndex) || rowIndex < 0 || rowIndex >= subtitleCount) continue;
        if (intersects(location, location, row)) return rowIndex;

        const rect = row.getBoundingClientRect();
        const verticalDistance =
            location.clientY < rect.top
                ? rect.top - location.clientY
                : location.clientY > rect.bottom
                  ? location.clientY - rect.bottom
                  : 0;
        if (verticalDistance < closestDistance) {
            closestDistance = verticalDistance;
            closestIndex = rowIndex;
        }
    }

    return closestIndex;
};

interface StylesProps {
    resizable: boolean;
}

const useSubtitlePlayerStyles = makeStyles<Theme, StylesProps, string>((theme) => ({
    container: {
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: theme.palette.background.default,
        width: ({ resizable }) => (resizable ? 'auto' : '100%'),
        '&:focus': {
            outline: 'none',
        },
    },
    noSubtitles: {
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 15,
        textAlign: 'center',
    },
}));

const useSubtitleRowStyles = makeStyles<Theme>((theme) => ({
    subtitleRow: {
        '&:hover': {
            backgroundColor: theme.palette.action.hover,
        },
        minWidth: 250,
    },
    selectedSubtitleRow: {
        minWidth: 250,
        '& td': {
            borderColor: theme.palette.background.paper,
        },
        animation: `$select-subtitle-row 300ms ${theme.transitions.easing.easeInOut} forwards`,
    },
    '@keyframes select-subtitle-row': {
        '100%': {
            backgroundColor: theme.palette.background.paper,
        },
    },
    unselectedSubtitleRow: {
        minWidth: 250,
        animation: `$unselect-subtitle-row 300ms ${theme.transitions.easing.easeInOut} forwards`,
    },
    '@keyframes unselect-subtitle-row': {
        '100%': {
            filter: 'brightness(.7)',
            backgroundColor: theme.palette.action.disabledBackground,
        },
    },
    subtitle: {
        fontSize: 20,
        paddingRight: 0,
        width: '100%',
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-wrap',
    },
    compressedSubtitle: {
        fontSize: 16,
        paddingRight: 0,
        width: '100%',
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-wrap',
    },
    disabledSubtitle: {
        color: 'transparent',
        backgroundColor: theme.palette.action.disabledBackground,
        borderRadius: 5,
    },
    unselectableSubtitle: {
        userSelect: 'none',
    },
    timestamp: {
        fontSize: 14,
        color: '#aaaaaa',
        textAlign: 'right',
        paddingRight: 15,
        paddingLeft: 5,
        userSelect: 'none',
    },
    copyButton: {
        textAlign: 'right',
        padding: 0,
    },
}));

enum SelectionState {
    insideSelection = 1,
    outsideSelection = 2,
}

interface SubtitleRowContext {
    compressed: boolean;
    showCopyButton: boolean;
    timestampDisplay: SubtitleListTimestampDisplay;
    disabledSubtitleTracks: { [track: number]: boolean };
    dictionaryTracks: DictionaryTrack[];
    richTextWindowRef: React.RefObject<RichTextWindow>;
    selectedSubtitleIndexes?: boolean[];
    highlightedJumpToSubtitleIndex?: number;
    currentSubtitleIndexes: ReadonlySet<number>;
    onClickSubtitle: (index: number) => void;
    onCopySubtitle: (event: React.MouseEvent<HTMLButtonElement, MouseEvent>, index: number) => void;
    onMouseOver: (e: React.MouseEvent) => void;
    onMouseOut: (e: React.MouseEvent) => void;
    lastScrollTimestampRef: React.MutableRefObject<number>;
    userScrollActiveRef: React.MutableRefObject<boolean>;
}

const selectionStateForIndex = (
    index: number,
    selectedSubtitleIndexes: boolean[] | undefined,
    highlightedJumpToSubtitleIndex: number | undefined
): SelectionState | undefined => {
    let selectionState: SelectionState | undefined;
    if (selectedSubtitleIndexes !== undefined) {
        selectionState = selectedSubtitleIndexes[index]
            ? SelectionState.insideSelection
            : SelectionState.outsideSelection;
    }
    if (highlightedJumpToSubtitleIndex !== undefined) {
        selectionState =
            highlightedJumpToSubtitleIndex === index ? SelectionState.insideSelection : SelectionState.outsideSelection;
    }
    return selectionState;
};

const scrollKeys = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'PageUp',
    'PageDown',
    'Home',
    'End',
    ' ',
]);

interface SubtitleScrollerContext {
    lastScrollTimestampRef: React.MutableRefObject<number>;
    userScrollActiveRef: React.MutableRefObject<boolean>;
}

const SubtitleScroller = React.forwardRef<HTMLDivElement, ScrollerProps & ContextProp<SubtitleScrollerContext>>(
    function SubtitleScroller({ style, context, ...rest }, ref) {
        const markUserScroll = () => {
            context.lastScrollTimestampRef.current = Date.now();
        };
        const startUserScroll = () => {
            context.userScrollActiveRef.current = true;
            markUserScroll();
        };
        const endUserScroll = () => {
            context.userScrollActiveRef.current = false;
            markUserScroll();
        };

        const contextRef = useRef(context);
        contextRef.current = context;

        useEffect(() => {
            const releasePointer = () => {
                if (!contextRef.current.userScrollActiveRef.current) return;
                contextRef.current.userScrollActiveRef.current = false;
                contextRef.current.lastScrollTimestampRef.current = Date.now();
            };
            const releaseKey = (event: KeyboardEvent) => {
                if (scrollKeys.has(event.key)) releasePointer();
            };

            window.addEventListener('pointerup', releasePointer);
            window.addEventListener('pointercancel', releasePointer);
            window.addEventListener('keyup', releaseKey);

            return () => {
                window.removeEventListener('pointerup', releasePointer);
                window.removeEventListener('pointercancel', releasePointer);
                window.removeEventListener('keyup', releaseKey);
            };
        }, []);

        return (
            <div
                {...rest}
                ref={ref}
                style={{ ...style, overflowX: 'auto', overscrollBehaviorY: 'contain' }}
                onWheel={markUserScroll}
                onTouchStart={startUserScroll}
                onTouchEnd={endUserScroll}
                onTouchMove={startUserScroll}
                onTouchCancel={endUserScroll}
                onPointerDown={startUserScroll}
                onPointerUp={endUserScroll}
                onPointerMove={(event) => {
                    if (event.buttons !== 0) startUserScroll();
                }}
                onPointerCancel={endUserScroll}
                onKeyDown={(event) => {
                    if (scrollKeys.has(event.key)) startUserScroll();
                }}
                onKeyUp={(event) => {
                    if (scrollKeys.has(event.key)) endUserScroll();
                }}
            />
        );
    }
);
interface SubtitleScrollDecision {
    hidden: boolean;
    lastScrollTimestamp: number;
    userScrollActive: boolean;
    now: number;
}

const shouldAutoScroll = ({ hidden, lastScrollTimestamp, userScrollActive, now }: SubtitleScrollDecision): boolean =>
    !hidden && !userScrollActive && now - lastScrollTimestamp > 5000;

const SubtitleTable = ({ context, children, ...rest }: TableProps & ContextProp<SubtitleRowContext>) => {
    void context;
    return (
        <Table {...rest}>
            {children}
            {/* Trailing spacer so the last row clears the controls. */}
            <tbody aria-hidden="true">
                <tr>
                    <td style={{ height: 75, border: 0, padding: 0 }} />
                </tr>
            </tbody>
        </Table>
    );
};

const SubtitleTableBody = React.forwardRef<HTMLTableSectionElement, TableBodyProps & ContextProp<SubtitleRowContext>>(
    function SubtitleTableBody({ context, ...rest }, ref) {
        void context;
        return <TableBody {...rest} ref={ref} />;
    }
);

const SubtitleTableRow = ({
    item,
    context,
    ...props
}: ItemProps<DisplaySubtitleModel> & ContextProp<SubtitleRowContext>) => {
    void item;
    const classes = useSubtitleRowStyles();
    const index = props['data-item-index'];
    const selectionState = selectionStateForIndex(
        index,
        context.selectedSubtitleIndexes,
        context.highlightedJumpToSubtitleIndex
    );

    let rowClassName: string;
    if (selectionState === undefined) {
        rowClassName = classes.subtitleRow;
    } else if (selectionState === SelectionState.insideSelection) {
        rowClassName = classes.selectedSubtitleRow;
    } else {
        rowClassName = classes.unselectedSubtitleRow;
    }

    return (
        <TableRow
            {...props}
            className={rowClassName}
            selected={context.currentSubtitleIndexes.has(index)}
            onClick={(event) => {
                const selection = document.getSelection();
                const row = event.currentTarget;
                const selectingText =
                    selection !== null &&
                    selection.type === 'Range' &&
                    !selection.isCollapsed &&
                    selection.anchorNode !== null &&
                    row.contains(selection.anchorNode);
                if (selectingText) return;
                context.onClickSubtitle(index);
            }}
        />
    );
};

interface SubtitleRowCellsProps {
    index: number;
    subtitle: DisplaySubtitleModel;
    selectionState: SelectionState | undefined;
    disabled: boolean;
    compressed: boolean;
    showCopyButton: boolean;
    timestampDisplay: SubtitleListTimestampDisplay;
    tokenAnnotationConfig?: TokenAnnotationConfig;
    rendered?: RenderedRichText;
    onCopySubtitle: (event: React.MouseEvent<HTMLButtonElement, MouseEvent>, index: number) => void;
    onMouseOver: (e: React.MouseEvent) => void;
    onMouseOut: (e: React.MouseEvent) => void;
}

// Memoized so that frequently-changing context state does not re-render the row content.
const SubtitleRowCells = React.memo(function SubtitleRowCells({
    index,
    subtitle,
    selectionState,
    disabled,
    compressed,
    showCopyButton,
    timestampDisplay,
    tokenAnnotationConfig,
    rendered,
    onCopySubtitle,
    onMouseOver,
    onMouseOut,
}: SubtitleRowCellsProps) {
    const classes = useSubtitleRowStyles();
    const { t } = useTranslation();
    const className = `${compressed ? classes.compressedSubtitle : classes.subtitle} asb-subtitles`.trim();
    const disabledClassName = disabled ? classes.disabledSubtitle : '';
    const content = subtitle.textImage ? (
        <SubtitleTextImage availableWidth={window.screen.availWidth / 2} subtitle={subtitle} scale={1} />
    ) : (
        <span
            className={disabledClassName}
            dangerouslySetInnerHTML={{
                __html: rendered?.richText ?? subtitle.text,
            }}
            data-track={subtitle.track}
            {...{
                [ASB_SUBTITLE_INDEX_ATTRIBUTE]: subtitle.index,
                [ASB_SUBTITLE_COPY_CUE_ATTRIBUTE]: '',
            }}
            style={tokenAnnotationStyleValues(tokenAnnotationConfig)}
            onMouseOver={onMouseOver}
            onMouseOut={onMouseOut}
        />
    );

    return (
        <>
            <TableCell className={className}>{content}</TableCell>
            {showCopyButton && (
                <TableCell className={classes.copyButton}>
                    <IconButton disabled={selectionState !== undefined} onClick={(e) => onCopySubtitle(e, index)}>
                        <NoteAddIcon fontSize={compressed ? 'small' : 'medium'} />
                    </IconButton>
                </TableCell>
            )}
            {timestampDisplay !== SubtitleListTimestampDisplay.hidden && (
                <Tooltip
                    title={`#${subtitle.index + 1} · ${t('settings.subtitleTrackChoice', {
                        trackNumber: subtitle.track + 1,
                    })}`}
                    placement="top"
                >
                    <TableCell className={classes.timestamp}>
                        <div>
                            <span style={{ display: 'none' }}>.</span>
                            <div>{`\n${subtitle.displayTime}\n`}</div>
                            {timestampDisplay === SubtitleListTimestampDisplay.startAndEnd && (
                                <div>{`\n${subtitle.displayEndTime}\n`}</div>
                            )}
                            <span style={{ display: 'none' }}>.</span>
                        </div>
                    </TableCell>
                </Tooltip>
            )}
        </>
    );
});

const renderSubtitleRow = (index: number, subtitle: DisplaySubtitleModel, context: SubtitleRowContext) => (
    <SubtitleRowCells
        index={index}
        subtitle={subtitle}
        selectionState={selectionStateForIndex(
            index,
            context.selectedSubtitleIndexes,
            context.highlightedJumpToSubtitleIndex
        )}
        disabled={!!context.disabledSubtitleTracks[subtitle.track]}
        compressed={context.compressed}
        showCopyButton={context.showCopyButton}
        timestampDisplay={context.timestampDisplay}
        tokenAnnotationConfig={context.dictionaryTracks[subtitle.track]?.dictionaryTokenAnnotationConfig.subtitlePlayer}
        rendered={renderRichTextForSubtitle(
            context.richTextWindowRef.current,
            subtitle,
            'subtitlePlayer',
            context.dictionaryTracks
        )}
        onCopySubtitle={context.onCopySubtitle}
        onMouseOver={context.onMouseOver}
        onMouseOut={context.onMouseOut}
    />
);

const computeSubtitleItemKey = (_index: number, subtitle: DisplaySubtitleModel) => subtitleKey(subtitle);

const subtitleTableComponents: TableComponents<DisplaySubtitleModel, SubtitleRowContext> = {
    Scroller: SubtitleScroller,
    Table: SubtitleTable,
    TableBody: SubtitleTableBody,
    TableRow: SubtitleTableRow,
};

interface SubtitleFindBarProps {
    inputRef: React.RefObject<HTMLInputElement | null>;
    query: string;
    placeholder: string;
    resultsLabel: string;
    hasMatches: boolean;
    onQueryChange: (query: string) => void;
    onNext: () => void;
    onPrevious: () => void;
    onClose: () => void;
}

const SubtitleFindBar = ({
    inputRef,
    query,
    placeholder,
    resultsLabel,
    hasMatches,
    onQueryChange,
    onNext,
    onPrevious,
    onClose,
}: SubtitleFindBarProps) => {
    return (
        <Paper
            elevation={6}
            sx={(theme) => ({
                position: 'absolute',
                top: theme.spacing(1),
                right: theme.spacing(2),
                // Keep the bar within the panel (e.g. a narrow side panel), leaving an equal margin on both sides.
                maxWidth: `calc(100% - ${theme.spacing(4)})`,
                boxSizing: 'border-box',
                zIndex: 10,
                display: 'flex',
                alignItems: 'center',
                gap: theme.spacing(0.25),
                paddingLeft: theme.spacing(1),
                paddingRight: theme.spacing(0.5),
                paddingTop: theme.spacing(0.5),
                paddingBottom: theme.spacing(0.5),
            })}
        >
            <TextField
                inputRef={inputRef}
                autoFocus
                variant="standard"
                placeholder={placeholder}
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        onClose();
                    } else if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.shiftKey) onPrevious();
                        else onNext();
                    }
                }}
                slotProps={{ htmlInput: { size: placeholder.length } }}
                sx={{ flexGrow: 0, flexShrink: 1, minWidth: 0 }}
            />
            <Typography
                variant="caption"
                sx={(theme) => ({
                    whiteSpace: 'nowrap',
                    color: theme.palette.text.secondary,
                    minWidth: 32,
                    textAlign: 'right',
                })}
            >
                {resultsLabel}
            </Typography>
            <IconButton size="small" disabled={!hasMatches} onClick={onPrevious}>
                <KeyboardArrowUpIcon fontSize="small" />
            </IconButton>
            <IconButton size="small" disabled={!hasMatches} onClick={onNext}>
                <KeyboardArrowDownIcon fontSize="small" />
            </IconButton>
            <IconButton size="small" onClick={onClose}>
                <CloseIcon fontSize="small" />
            </IconButton>
        </Paper>
    );
};

interface SubtitleSelectionBarProps {
    selectedCount: number;
    mineLabel: string;
    cancelLabel: string;
    onMine: () => void;
    onCancel: () => void;
}

const SubtitleSelectionBar = ({
    selectedCount,
    mineLabel,
    cancelLabel,
    onMine,
    onCancel,
}: SubtitleSelectionBarProps) => {
    return (
        <Paper
            elevation={6}
            sx={(theme) => ({
                position: 'absolute',
                top: theme.spacing(1),
                right: theme.spacing(2),
                maxWidth: `calc(100% - ${theme.spacing(4)})`,
                boxSizing: 'border-box',
                zIndex: 10,
                display: 'flex',
                alignItems: 'center',
                gap: theme.spacing(0.75),
                paddingLeft: theme.spacing(1.25),
                paddingRight: theme.spacing(0.5),
                paddingTop: theme.spacing(0.5),
                paddingBottom: theme.spacing(0.5),
            })}
        >
            <Typography variant="body2" sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                {selectedCount}
            </Typography>
            <Button
                size="small"
                variant="contained"
                color="primary"
                startIcon={<NoteAddIcon fontSize="small" />}
                onClick={onMine}
            >
                {mineLabel}
            </Button>
            <IconButton size="small" aria-label={cancelLabel} onClick={onCancel}>
                <CloseIcon fontSize="small" />
            </IconButton>
        </Paper>
    );
};

interface ResizeHandleProps extends React.HTMLAttributes<HTMLDivElement> {
    isResizing: boolean;
}

const ResizeHandle = React.forwardRef(function ResizeHandle(
    { isResizing, style, ...rest }: ResizeHandleProps,
    ref: ForwardedRef<HTMLDivElement>
) {
    return (
        <div
            ref={ref}
            style={{
                ...style,
                position: 'absolute',
                top: 0,
                width: isResizing ? 30 : isMobile ? 20 : 5,
                left: isResizing ? -15 : -2.5,
                height: '100%',
                cursor: 'col-resize',
            }}
            {...rest}
        />
    );
});

export interface SubtitlePlayerHandle {
    selectPauseToken: (target: TokenSelectionLocation, options?: { onlyIfUnselected?: boolean }) => boolean;
    clearPauseTokenSelection: () => void;
}

interface SubtitlePlayerProps {
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    ref?: Ref<SubtitlePlayerHandle>;
    clock: Clock;
    extension: ChromeExtension;
    onSeek: (progress: number, shouldPlay: boolean) => void;
    onCopy: (
        subtitle: SubtitleModel,
        surroundingSubtitles: SubtitleModel[],
        postMineAction: PostMineAction,
        forceUseGivenSubtitle?: boolean,
        cardTextFieldValues?: CardTextFieldValues,
        cardId?: string,
        forceCapture?: ForceCaptureKind[]
    ) => void;
    onOffsetChange: (offset: number) => void;
    onToggleSubtitleTrack: (track: number) => void;
    onMarkTokenStatus: (token: string, track: number, status: TokenStatus) => void;
    onToggleTokenIgnored: (token: string, track: number) => void;
    onAutoCopySubtitles: (subtitles: SubtitleModel[]) => void;
    onMouseOver: (e: React.MouseEvent) => void;
    onMouseOut: (e: React.MouseEvent) => void;
    onResizeStart?: () => void;
    onResizeEnd?: (width: number) => void;
    subtitles: DisplaySubtitleModel[];
    subtitleCollection: SubtitleAnnotations | SubtitleCollection<DisplaySubtitleModel>;
    playbackState?: PlaybackState;
    length: number;
    jumpToSubtitle?: SubtitleModel;
    onJumpToSubtitleHandled?: () => void;
    compressed: boolean;
    resizable: boolean;
    showCopyButton: boolean;
    loading: boolean;
    drawerOpen: boolean;
    displayHelp?: string;
    disableKeyEvents: boolean;
    disableMiningBinds: boolean;
    lastJumpToTopTimestamp: number;
    hidden: boolean;
    disabledSubtitleTracks: { [track: number]: boolean };
    settings: AsbplayerSettings;
    keyBinder: KeyBinder;
    maxResizeWidth: number;
    minResizeWidth: number;
    initialWidth?: number;
    externalCommands?: ExternalCommandDispatcher;
}

export default function SubtitlePlayer({
    onSettingsChanged,
    ref,
    clock,
    extension,
    onSeek,
    onCopy,
    onOffsetChange,
    onToggleSubtitleTrack,
    onMarkTokenStatus,
    onToggleTokenIgnored,
    onAutoCopySubtitles,
    onMouseOver,
    onMouseOut,
    onResizeStart,
    onResizeEnd,
    subtitles,
    subtitleCollection,
    playbackState,
    length,
    jumpToSubtitle,
    onJumpToSubtitleHandled,
    compressed,
    resizable,
    showCopyButton,
    loading,
    drawerOpen,
    displayHelp,
    disableKeyEvents,
    disableMiningBinds,
    lastJumpToTopTimestamp,
    hidden,
    disabledSubtitleTracks,
    settings,
    keyBinder,
    maxResizeWidth,
    minResizeWidth,
    initialWidth,
    externalCommands,
}: SubtitlePlayerProps) {
    useRecipeKeyBindings(keyBinder, settings, onSettingsChanged, disableKeyEvents, subtitles);
    const hasSubtitles = !!subtitles?.length;
    const playbackSettings = useMemo(
        () => (hasSubtitles ? settingsWithActiveRecipe(settings) : settings),
        [hasSubtitles, settings]
    );
    const { t } = useTranslation();
    const clockRef = useRef<Clock>(clock);
    clockRef.current = clock;
    const subtitleListRef = useRef<DisplaySubtitleModel[]>([]);
    subtitleListRef.current = subtitles;
    const playbackStateRef = useRef(playbackState);
    playbackStateRef.current = playbackState;
    const disabledSubtitleTracksRef = useRef(disabledSubtitleTracks);
    disabledSubtitleTracksRef.current = disabledSubtitleTracks;

    const virtuosoRef = useRef<TableVirtuosoHandle>(null);
    const scrollerElementRef = useRef<HTMLElement | null>(null);
    const handleScrollerRef = useCallback((element: HTMLElement | Window | null) => {
        scrollerElementRef.current = element instanceof HTMLElement ? element : null;
    }, []);

    const richTextWindowRef = useRef<RichTextWindow>(emptyRichTextWindow());
    const visibleRangeRef = useRef<ListRange>({ startIndex: 0, endIndex: 0 });
    const handleVisibleRangeChanged = useCallback((range: ListRange) => {
        visibleRangeRef.current = range;
    }, []);

    const handleRangeChanged = useCallback(
        (range: ListRange) => {
            handleVisibleRangeChanged(range);
            if (!subtitleListRef.current?.length) return;
            const windowSubtitles = subtitleListRef.current.slice(range.startIndex, range.endIndex + 1);
            richTextWindowRef.current = renderRichTextWindow(
                richTextWindowRef.current,
                windowSubtitles,
                'subtitlePlayer',
                playbackSettings.dictionaryTracks
            );
        },
        [playbackSettings.dictionaryTracks, handleVisibleRangeChanged]
    );

    useEffect(() => {
        const range = richTextWindowRef.current.range;
        richTextWindowRef.current = emptyRichTextWindow();
        if (range && subtitles?.length) {
            const windowSubtitles = subtitles.slice(range.min, range.max + 1);
            richTextWindowRef.current = renderRichTextWindow(
                richTextWindowRef.current,
                windowSubtitles,
                'subtitlePlayer',
                playbackSettings.dictionaryTracks
            );
        }
    }, [subtitles, playbackSettings.dictionaryTracks]);

    const subtitleCollectionRef = useRef<SubtitleAnnotations | SubtitleCollection<DisplaySubtitleModel>>(
        subtitleCollection
    );
    subtitleCollectionRef.current = subtitleCollection;

    const highlightedSubtitleIndexesRef = useRef<ReadonlySet<number>>(new Set());
    const autoCopySubtitleIndexesRef = useRef<ReadonlySet<number>>(new Set());
    const [currentSubtitleIndexes, setCurrentSubtitleIndexes] = useState<ReadonlySet<number>>(new Set());
    const [dragSelectedIndexes, setDragSelectedIndexes] = useState<boolean[]>();
    const [touchSelectedIndexes, setTouchSelectedIndexes] = useState<ReadonlySet<number>>();
    const touchSelectedIndexesRef = useRef<ReadonlySet<number> | undefined>(undefined);
    touchSelectedIndexesRef.current = touchSelectedIndexes;
    const [highlightedJumpToSubtitleIndex, setHighlightedJumpToSubtitleIndex] = useState<number>();
    const disableKeyEventsRef = useRef<boolean>(disableKeyEvents);
    disableKeyEventsRef.current = disableKeyEvents;
    const lengthRef = useRef<number>(0);
    lengthRef.current = length;
    const hiddenRef = useRef<boolean>(false);
    hiddenRef.current = hidden;
    const lastScrollTimestampRef = useRef<number>(0);
    const userScrollActiveRef = useRef<boolean>(false);
    const requestAnimationRef = useRef<number>(undefined);
    const drawerOpenRef = useRef<boolean>(undefined);
    drawerOpenRef.current = drawerOpen;
    const classes = useSubtitlePlayerStyles({ resizable });
    const onAutoCopySubtitlesRef = useRef<(subtitles: SubtitleModel[]) => void>(undefined);
    onAutoCopySubtitlesRef.current = onAutoCopySubtitles;
    const tokenSelectionCurrentTime = useCallback(() => clock.time({ maxMs: length }), [clock, length]);
    const tokenSelectionSeekableTracks = useCallback(() => settingsRef.current.seekableTracks, []);
    const tokenSelectionDisabled = useCallback(() => disableKeyEvents, [disableKeyEvents]);
    const handleTokenSelectionMatch = useCallback(
        (match: TokenJumpMatch) => {
            onSeek(match.subtitle.start, clock.running ?? false);
            lastScrollTimestampRef.current = Date.now();

            if (!hiddenRef.current) {
                virtuosoRef.current?.scrollToIndex({
                    index: match.subtitleArrayIndex,
                    align: 'center',
                    behavior: 'smooth',
                });
            }
        },
        [clock.running, onSeek]
    );
    const { selectToken, requestTokenSelection, clearTokenSelection, clearPauseTokenSelection } = useTokenSelection({
        rootRef: scrollerElementRef,
        maxAttempts: 20,
        keyBinder,
        subtitles,
        getCurrentTime: tokenSelectionCurrentTime,
        getSeekableTracks: tokenSelectionSeekableTracks,
        onMatch: handleTokenSelectionMatch,
        disabledGetter: tokenSelectionDisabled,
    });
    useImperativeHandle(
        ref,
        () => ({
            selectPauseToken: (target, options) => {
                const subtitle = subtitleListRef.current.find((subtitle) => subtitle.index === target.subtitleIndex);
                if (hiddenRef.current || !subtitle || disabledSubtitleTracks[subtitle.track]) return false;
                if (selectToken(target, { ...options, autoPause: true })) return true;
                const index = subtitleListRef.current.findIndex((subtitle) => subtitle.index === target.subtitleIndex);
                if (index >= 0) virtuosoRef.current?.scrollToIndex({ index, align: 'center', behavior: 'auto' });
                return false;
            },
            clearPauseTokenSelection,
        }),
        [selectToken, clearPauseTokenSelection, disabledSubtitleTracks]
    );
    const find = useSubtitleFind({
        subtitles,
        dictionaryTracks: playbackSettings.dictionaryTracks,
        disableKeyEventsRef,
        hiddenRef,
        lastScrollTimestampRef,
        subtitleListRef,
        virtuosoRef,
        visibleRangeRef,
        setHighlightedJumpToSubtitleIndex,
        requestTokenSelection,
        clearTokenSelection,
    });

    const updateShowingSubtitles = useCallback(
        ({
            highlighted,
            autoCopy,
        }: {
            highlighted: readonly IndexedSubtitleModel[];
            autoCopy: readonly IndexedSubtitleModel[];
        }) => {
            const currentSubtitleIndexes = new Set<number>();
            let smallestIndex: number | undefined;

            for (const subtitle of highlighted) {
                currentSubtitleIndexes.add(subtitle.index);
                if (smallestIndex === undefined || subtitle.index < smallestIndex) smallestIndex = subtitle.index;
            }

            if (!setsEqual(currentSubtitleIndexes, highlightedSubtitleIndexesRef.current)) {
                highlightedSubtitleIndexesRef.current = currentSubtitleIndexes;
                setCurrentSubtitleIndexes(currentSubtitleIndexes);

                if (smallestIndex !== undefined) {
                    const allowScroll = shouldAutoScroll({
                        hidden: hiddenRef.current,
                        lastScrollTimestamp: lastScrollTimestampRef.current,
                        userScrollActive: userScrollActiveRef.current,
                        now: Date.now(),
                    });

                    if (allowScroll) {
                        virtuosoRef.current?.scrollToIndex({
                            index: smallestIndex,
                            align: 'center',
                            behavior: 'smooth',
                        });
                    }
                }
            }

            const autoCopySubtitleIndexes = new Set(autoCopy.map((subtitle) => subtitle.index));
            if (!setsEqual(autoCopySubtitleIndexes, autoCopySubtitleIndexesRef.current)) {
                autoCopySubtitleIndexesRef.current = autoCopySubtitleIndexes;
                if (autoCopy.length) onAutoCopySubtitlesRef.current?.([...autoCopy]);
            }
        },
        []
    );

    useEffect(() => {
        if (playbackState === undefined) return;

        const showingSubtitles = playbackState.showingSubtitleIndexes
            .map((index) => subtitleListRef.current[index])
            .filter((subtitle): subtitle is DisplaySubtitleModel => subtitle !== undefined);
        updateShowingSubtitles({
            highlighted: showingSubtitles.length
                ? showingSubtitles
                : (subtitleCollectionRef.current.subtitlesAt(playbackState.timestampMs).lastShown ?? []),
            autoCopy: showingSubtitles,
        });
    }, [playbackState, subtitles, updateShowingSubtitles]);

    useEffect(() => {
        if (playbackState !== undefined) return;

        const update = () => {
            const timestamp = clockRef.current.time({ maxMs: lengthRef.current });
            const slice = subtitleCollectionRef.current.subtitlesAt(timestamp);
            updateShowingSubtitles({
                highlighted: slice.showing.length ? slice.showing : (slice.lastShown ?? []),
                autoCopy: slice.showing,
            });
            requestAnimationRef.current = requestAnimationFrame(update);
        };

        requestAnimationRef.current = requestAnimationFrame(update);

        return () => {
            if (requestAnimationRef.current !== undefined) {
                cancelAnimationFrame(requestAnimationRef.current);
            }
        };
    }, [playbackState, updateShowingSubtitles]);

    const scrollToCurrentSubtitle = useCallback(() => {
        const indexes = highlightedSubtitleIndexesRef.current;
        if (indexes.size === 0) return;
        virtuosoRef.current?.scrollToIndex({
            index: Math.min(...indexes),
            align: 'center',
            behavior: 'smooth',
        });
    }, []);

    const scrollToSubtitle = useCallback((subtitle: SubtitleModel) => {
        if (hiddenRef.current || subtitle.index === undefined) return;
        lastScrollTimestampRef.current = Date.now();
        virtuosoRef.current?.scrollToIndex({
            index: subtitle.index,
            align: 'center',
            behavior: 'smooth',
        });
    }, []);

    useEffect(() => {
        if (hidden) {
            return;
        }

        function scrollIfVisible() {
            if (document.visibilityState === 'visible') {
                scrollToCurrentSubtitle();
            }
        }

        document.addEventListener('visibilitychange', scrollIfVisible);

        return () => document.removeEventListener('visibilitychange', scrollIfVisible);
    }, [hidden, scrollToCurrentSubtitle]);

    useEffect(() => {
        if (!hidden) {
            scrollToCurrentSubtitle();
        }
    }, [hidden, scrollToCurrentSubtitle]);

    useEffect(() => {
        if (hiddenRef.current || !subtitleListRef.current?.length) return;
        lastScrollTimestampRef.current = Date.now();
        virtuosoRef.current?.scrollToIndex({
            index: 0,
            align: 'center',
            behavior: 'smooth',
        });
    }, [lastJumpToTopTimestamp]);

    useEffect(() => {
        return keyBinder.bindAdjustOffset(
            (event, offset) => {
                event.preventDefault();
                event.stopPropagation();
                onOffsetChange(offset);
            },
            () => disableKeyEvents,
            () => subtitles
        );
    }, [keyBinder, onOffsetChange, disableKeyEvents, subtitles]);

    useEffect(() => {
        return keyBinder.bindResetOffet(
            (event) => {
                event.preventDefault();
                event.stopPropagation();
                onOffsetChange(0);
            },
            () => disableKeyEvents || !subtitles?.length
        );
    }, [keyBinder, onOffsetChange, disableKeyEvents, subtitles?.length]);

    useEffect(() => {
        return keyBinder.bindOffsetToSubtitle(
            (event, offset) => {
                event.preventDefault();
                event.stopPropagation();
                onOffsetChange(offset);
            },
            () => disableKeyEvents,
            () => clock.time({ maxMs: length }),
            () => subtitles,
            () => playbackSettings.seekableTracks
        );
    }, [keyBinder, onOffsetChange, disableKeyEvents, clock, subtitles, length, playbackSettings.seekableTracks]);

    useEffect(() => {
        return keyBinder.bindSeekToSubtitle(
            (event, subtitle) => {
                event.preventDefault();
                event.stopPropagation();
                onSeek(subtitle.start, clock.running ?? false);
                scrollToSubtitle(subtitle);
            },
            () => disableKeyEvents,
            () => clock.time({ maxMs: length }),
            () => subtitles,
            () => settingsRef.current.seekableTracks
        );
    }, [keyBinder, onSeek, subtitles, disableKeyEvents, clock, length, scrollToSubtitle]);

    useEffect(() => {
        return keyBinder.bindSeekToBeginningOfCurrentSubtitle(
            (event, subtitle) => {
                event.preventDefault();
                event.stopPropagation();
                onSeek(subtitle.start, settings.alwaysPlayOnSubtitleRepeat || clock.running);
            },
            () => disableKeyEvents,
            () => clock.time({ maxMs: length }),
            () => subtitles,
            () => settingsRef.current.seekableTracks
        );
    }, [keyBinder, onSeek, subtitles, disableKeyEvents, clock, length, settings.alwaysPlayOnSubtitleRepeat]);

    useEffect(() => {
        return keyBinder.bindSeekBackwardOrForward(
            (event, forward) => {
                event.stopPropagation();
                event.preventDefault();
                if (forward) {
                    onSeek(
                        Math.min(length, clock.time({ maxMs: length }) + settings.seekDuration * 1000),
                        clock.running
                    );
                } else {
                    onSeek(Math.max(0, clock.time({ maxMs: length }) - settings.seekDuration * 1000), clock.running);
                }
            },
            () => disableKeyEvents
        );
    }, [keyBinder, clock, length, disableKeyEvents, settings.seekDuration, onSeek]);

    useEffect(() => {
        if (!jumpToSubtitle || !subtitles) {
            return;
        }

        let jumpToIndex = -1;
        let i = 0;
        for (const s of subtitles) {
            if (s.originalStart === jumpToSubtitle.originalStart && jumpToSubtitle.text.includes(s.text)) {
                jumpToIndex = i;
                break;
            }
            ++i;
        }

        const target = jumpToIndex !== -1 ? subtitles[jumpToIndex] : jumpToSubtitle;
        onSeek(target.start, clock.running);
        onJumpToSubtitleHandled?.();

        if (!hiddenRef.current && jumpToIndex !== -1) {
            lastScrollTimestampRef.current = Date.now();
            virtuosoRef.current?.scrollToIndex({
                index: jumpToIndex,
                align: 'center',
                behavior: 'smooth',
            });
            setHighlightedJumpToSubtitleIndex(jumpToIndex);
            setTimeout(() => setHighlightedJumpToSubtitleIndex(undefined), 1000);
        }
    }, [jumpToSubtitle, subtitles, onSeek, onJumpToSubtitleHandled, clock]);

    const currentMockSubtitle = useCallback(() => {
        const timestamp = clock.time({ maxMs: length });
        const end = Math.min(timestamp + 5000, length);
        return {
            text: '',
            start: timestamp,
            originalStart: timestamp,
            end: end,
            originalEnd: end,
            track: 0,
        };
    }, [clock, length]);

    const calculateSurroundingSubtitlesForIndex = useCallback(
        (index: number) => {
            if (!subtitles || subtitles.length === 0) {
                return mockSurroundingSubtitles(currentMockSubtitle(), length, 5000);
            }

            return surroundingSubtitles(
                subtitles,
                index,
                settings.surroundingSubtitlesCountRadius,
                settings.surroundingSubtitlesTimeRadius
            );
        },
        [
            length,
            subtitles,
            currentMockSubtitle,
            settings.surroundingSubtitlesCountRadius,
            settings.surroundingSubtitlesTimeRadius,
        ]
    );

    const calculateSurroundingSubtitles = useCallback(() => {
        if (highlightedSubtitleIndexesRef.current.size === 0) {
            return [];
        }

        const index = Math.min(...highlightedSubtitleIndexesRef.current);
        return calculateSurroundingSubtitlesForIndex(index);
    }, [calculateSurroundingSubtitlesForIndex]);

    const calculateCurrentSubtitle = useCallback(() => {
        if (!subtitles || subtitles.length === 0) {
            const timestamp = clock.time({ maxMs: length });
            const end = Math.min(timestamp + 5000, length);
            return {
                text: '',
                start: timestamp,
                originalStart: timestamp,
                end: end,
                originalEnd: end,
                track: 0,
            };
        }

        const subtitleIndexes = highlightedSubtitleIndexesRef.current;
        if (subtitleIndexes.size === 0) {
            return undefined;
        }

        const index = Math.min(...subtitleIndexes);
        return subtitles[index];
    }, [clock, subtitles, length]);

    useEffect(() => {
        return keyBinder.bindCopyCurrentSubtitle(
            () => {
                const state = playbackStateRef.current;
                const current = state
                    ? state.showingSubtitleIndexes
                          .filter((index) => !state.hiddenSubtitleIndexes?.includes(index))
                          .map((index) => subtitleListRef.current[index])
                          .filter((subtitle) => subtitle !== undefined)
                    : subtitleCollectionRef.current.subtitlesAt(clockRef.current.time({ maxMs: lengthRef.current }))
                          .showing;

                return copySubtitleText(enabledSubtitlesInDisplayOrder(current, disabledSubtitleTracksRef.current));
            },
            () => disableKeyEventsRef.current
        );
    }, [keyBinder]);

    useEffect(() => {
        return keyBinder.bindCopy(
            (event, subtitle) => {
                event.preventDefault();
                event.stopPropagation();
                onCopy(subtitle, calculateSurroundingSubtitles(), PostMineAction.none);
            },
            () => disableKeyEvents || disableMiningBinds,
            () => calculateCurrentSubtitle()
        );
    }, [
        keyBinder,
        disableKeyEvents,
        disableMiningBinds,
        calculateCurrentSubtitle,
        calculateSurroundingSubtitles,
        onCopy,
    ]);

    const copyFromExternalCommandClient = useCallback(
        ({ postMineAction, text, word, definition, customFieldValues, cardId, forceCapture }: MineSubtitleParams) => {
            if (!subtitles || subtitles.length === 0) {
                return false;
            }

            let index = -1;

            if (text) {
                index = subtitles.findIndex((s) => s.text === text);

                if (index === -1) {
                    const trimmedText = text.trim();
                    index =
                        subtitles.filter((s) => s.text.includes(trimmedText)).length === 1
                            ? subtitles.findIndex((s) => s.text.includes(trimmedText))
                            : -1;
                }
            }

            const subtitle = index === -1 ? calculateCurrentSubtitle() : subtitles[index];

            if (subtitle) {
                const surroundingSubtitles =
                    index === -1 ? calculateSurroundingSubtitles() : calculateSurroundingSubtitlesForIndex(index);
                const cardTextFieldValues = {
                    text:
                        settings.alwaysUseSubtitleForSentence || index !== -1
                            ? extractText(subtitle, surroundingSubtitles)
                            : text,
                    word,
                    definition,
                    customFieldValues,
                };
                onCopy(subtitle, surroundingSubtitles, postMineAction, true, cardTextFieldValues, cardId, forceCapture);
                return true;
            }

            return false;
        },
        [
            onCopy,
            calculateCurrentSubtitle,
            calculateSurroundingSubtitles,
            calculateSurroundingSubtitlesForIndex,
            subtitles,
            settings.alwaysUseSubtitleForSentence,
        ]
    );

    useEffect(() => {
        const onMineSubtitle = async ({
            body: {
                fields: receivedFields,
                postMineAction: receivedPostMineAction,
                mediaId,
                asbplayerCardId,
                forceCapture,
            },
        }: MineSubtitleCommand) => {
            if (mediaId !== undefined && mediaId !== localMediaId(extension.id)) {
                return false;
            }

            const fields = receivedFields ?? {};
            const word = fields[settings.wordField] || undefined;
            const definition = fields[settings.definitionField] || undefined;
            const text = fields[settings.sentenceField] || undefined;
            const customFieldValues = Object.fromEntries(
                Object.entries(settings.customAnkiFields)
                    .map(([asbplayerFieldName, ankiFieldName]) => {
                        const fieldValue = fields[ankiFieldName];

                        if (fieldValue === undefined) {
                            return undefined;
                        }

                        return [asbplayerFieldName, fieldValue];
                    })
                    .filter((entry) => entry !== undefined)
            );
            const postMineAction = receivedPostMineAction ?? PostMineAction.showAnkiDialog;
            return copyFromExternalCommandClient({
                postMineAction,
                text,
                word,
                definition,
                customFieldValues,
                cardId: asbplayerCardId,
                forceCapture,
            });
        };

        return externalCommands?.setHandlers({ onMineSubtitle });
    }, [externalCommands, extension, settings, copyFromExternalCommandClient]);

    useEffect(() => {
        if (extension.installed) {
            return extension.subscribe((message: ExtensionMessage) => {
                if (message.data.command !== 'copy-subtitle-with-additional-fields') {
                    return;
                }

                copyFromExternalCommandClient(message.data as CopySubtitleWithAdditionalFieldsMessage);
            });
        }
    }, [extension, copyFromExternalCommandClient]);

    useEffect(() => {
        return keyBinder.bindToggleSubtitleTrackInList(
            (event, track) => {
                event.preventDefault();
                event.stopPropagation();
                onToggleSubtitleTrack(track);
            },
            () => disableKeyEvents || !subtitles?.length
        );
    }, [keyBinder, disableKeyEvents, onToggleSubtitleTrack, subtitles?.length]);

    const mineCard = useCallback(
        (event: KeyboardEvent, postMineAction: PostMineAction) => {
            event.preventDefault();
            event.stopPropagation();
            const currentSubtitle = calculateCurrentSubtitle();

            if (currentSubtitle) {
                onCopy(currentSubtitle, calculateSurroundingSubtitles(), postMineAction);
            }
        },
        [onCopy, calculateCurrentSubtitle, calculateSurroundingSubtitles]
    );

    useEffect(() => {
        return keyBinder.bindAnkiExport(
            (event) => mineCard(event, PostMineAction.showAnkiDialog),
            () => disableKeyEvents || disableMiningBinds
        );
    }, [mineCard, keyBinder, disableKeyEvents, disableMiningBinds]);

    useEffect(() => {
        return keyBinder.bindUpdateLastCard(
            (event) => mineCard(event, PostMineAction.updateLastCard),
            () => disableKeyEvents || disableMiningBinds
        );
    }, [mineCard, keyBinder, disableKeyEvents, disableMiningBinds]);

    useEffect(() => {
        return keyBinder.bindExportCard(
            (event) => mineCard(event, PostMineAction.exportCard),
            () => disableKeyEvents || disableMiningBinds
        );
    }, [mineCard, keyBinder, disableKeyEvents, disableMiningBinds]);

    const handleClick = useCallback((index: number) => {
        if (touchSelectedIndexesRef.current) {
            setTouchSelectedIndexes((previous) => {
                if (!previous) return;
                const next = new Set(previous);
                if (next.has(index)) next.delete(index);
                else next.add(index);
                return next.size ? next : undefined;
            });
            return;
        }

        const currentSubtitles = subtitleListRef.current;
        if (!currentSubtitles) {
            return;
        }

        onSeekRef.current(
            currentSubtitles[index].start,
            !clockRef.current.running && highlightedSubtitleIndexesRef.current.has(index)
        );
    }, []);

    // Avoid re-rendering the entire subtitle table by having handleCopy operate on refs
    const calculateSurroundingSubtitlesForIndexRef = useRef(calculateSurroundingSubtitlesForIndex);
    calculateSurroundingSubtitlesForIndexRef.current = calculateSurroundingSubtitlesForIndex;
    const settingsRef = useRef(playbackSettings);
    settingsRef.current = playbackSettings;
    const onCopyRef = useRef(onCopy);
    onCopyRef.current = onCopy;
    const onSeekRef = useRef(onSeek);
    onSeekRef.current = onSeek;

    const handleCopy = useCallback((e: React.MouseEvent<HTMLButtonElement, MouseEvent>, index: number) => {
        e.preventDefault();
        e.stopPropagation();

        const currentSubtitles = subtitleListRef.current;
        if (!currentSubtitles) {
            return;
        }

        onCopyRef.current(
            currentSubtitles[index],
            calculateSurroundingSubtitlesForIndexRef.current(index),
            settingsRef.current.clickToMineDefaultAction,
            true
        );
    }, []);

    const containerRef = useRef<HTMLDivElement>(null);
    const { width, setWidth, enableResize, cancelPendingTouchResize, isResizing } = useResize({
        initialWidth: calculateInitialWidth,
        minWidth: minResizeWidth,
        maxWidth: maxResizeWidth,
        resizable,
        touchTargetRef: containerRef,
        onResizeStart,
        onResizeEnd,
    });

    useEffect(() => {
        if (!resizable || initialWidth === undefined || maxResizeWidth < minResizeWidth) {
            return;
        }

        const clampedInitialWidth = clampSubtitlePlayerWidth(initialWidth, minResizeWidth, maxResizeWidth);
        setWidth(clampedInitialWidth);
    }, [resizable, initialWidth, minResizeWidth, maxResizeWidth, setWidth]);

    // Scroll to selected subtitle when layout changes
    useEffect(() => {
        // Small delay to allow layout to settle
        const timer = setTimeout(() => {
            scrollToCurrentSubtitle();
        }, 50);
        return () => clearTimeout(timer);
    }, [width, scrollToCurrentSubtitle]);

    useEffect(() => {
        lastKnownWidth = width;
    }, [width, maxResizeWidth]);

    const { dragging, draggingStartLocation, draggingCurrentLocation } = useDragging({
        holdToDragMs: 750,
    });

    const handleTwoFingerHold = useCallback((location: ScreenLocation) => {
        const scroller = scrollerElementRef.current;
        const subtitleCount = subtitleListRef.current?.length ?? 0;
        if (!scroller || !subtitleCount) return;

        const rowIndex = rowIndexAtLocation(scroller, location, subtitleCount);
        if (rowIndex === undefined) return;
        document.getSelection()?.removeAllRanges();
        setTouchSelectedIndexes(new Set([rowIndex]));
    }, []);

    useMultiFingerHold({
        targetRef: containerRef,
        touchCount: 2,
        holdMs: 600,
        enabled: showCopyButton && !disableKeyEvents && !isResizing && !touchSelectedIndexes,
        onHold: handleTwoFingerHold,
    });

    const { openFind, inputRef: findInputRef } = find;
    const handleThreeFingerHold = useCallback(() => {
        cancelPendingTouchResize();
        setTouchSelectedIndexes(undefined);
        openFind();
    }, [cancelPendingTouchResize, openFind]);

    const handleThreeFingerHoldRelease = useCallback(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
    }, [findInputRef]);

    useMultiFingerHold({
        targetRef: containerRef,
        touchCount: 3,
        holdMs: 600,
        enabled: !disableKeyEvents && !isResizing && !find.open && hasSubtitles,
        onHold: handleThreeFingerHold,
        onReleaseAfterHold: handleThreeFingerHoldRelease,
    });

    useEffect(() => {
        setTouchSelectedIndexes(undefined);
    }, [subtitles, showCopyButton]);

    const mineSubtitles = useCallback(
        (selectedSubtitles: SubtitleModel[]) => {
            const enabledSubtitles = selectedSubtitles.filter((s) => !disabledSubtitleTracks[s.track]);
            if (!enabledSubtitles.length) return;

            const startTimestamp = Math.min(...enabledSubtitles.map((s) => s.start));
            const endTimestamp = Math.max(...enabledSubtitles.map((s) => s.end));
            const { surroundingSubtitles } = surroundingSubtitlesAroundInterval(
                subtitles,
                startTimestamp,
                endTimestamp,
                settings.surroundingSubtitlesCountRadius,
                settings.surroundingSubtitlesTimeRadius
            );

            if (!surroundingSubtitles) return;

            const mergedSubtitle = {
                text: enabledSubtitles.map((s) => s.text).join('\n'),
                start: startTimestamp,
                end: endTimestamp,
                originalStart: Math.min(...enabledSubtitles.map((s) => s.originalStart)),
                originalEnd: Math.max(...enabledSubtitles.map((s) => s.originalEnd)),
                track: 0,
            };
            onCopy(mergedSubtitle, surroundingSubtitles, PostMineAction.showAnkiDialog, true);
        },
        [
            disabledSubtitleTracks,
            onCopy,
            settings.surroundingSubtitlesCountRadius,
            settings.surroundingSubtitlesTimeRadius,
            subtitles,
        ]
    );

    const handleMineTouchSelection = useCallback(() => {
        const selected = touchSelectedIndexesRef.current;
        if (!selected || !subtitles) return;

        setTouchSelectedIndexes(undefined);
        const selectedSubtitles = Array.from(selected)
            .sort((a, b) => a - b)
            .map((index) => subtitles[index])
            .filter((s): s is DisplaySubtitleModel => s !== undefined);
        mineSubtitles(selectedSubtitles);
    }, [mineSubtitles, subtitles]);

    const handleCancelTouchSelection = useCallback(() => {
        setTouchSelectedIndexes(undefined);
    }, []);

    useEffect(() => {
        if (
            !dragging ||
            !draggingStartLocation ||
            !draggingCurrentLocation ||
            isResizing ||
            !showCopyButton ||
            disableKeyEvents
        ) {
            setDragSelectedIndexes(undefined);
            return;
        }

        const subtitleCount = subtitleListRef.current?.length ?? 0;
        const selected = new Array<boolean>(subtitleCount).fill(false);
        const scroller = scrollerElementRef.current;
        if (scroller) {
            for (const row of scroller.querySelectorAll<HTMLElement>('tr[data-item-index]')) {
                const rowIndex = Number(row.getAttribute('data-item-index'));
                if (Number.isNaN(rowIndex)) continue;
                if (rowIndex >= subtitleCount) continue;
                if (!intersects(draggingStartLocation, draggingCurrentLocation, row)) continue;
                selected[rowIndex] = true;
            }
        }

        setDragSelectedIndexes(selected);
    }, [dragging, draggingStartLocation, draggingCurrentLocation, isResizing, showCopyButton, disableKeyEvents]);

    useEffect(() => {
        if (subtitles && !dragging && !isResizing && dragSelectedIndexes?.length) {
            const selectedSubtitles = dragSelectedIndexes
                .map((selected, index) => (selected ? subtitles[index] : undefined))
                .filter((s): s is DisplaySubtitleModel => s !== undefined);
            mineSubtitles(selectedSubtitles);
        }
    }, [dragging, isResizing, dragSelectedIndexes, subtitles, mineSubtitles]);

    const selectedSubtitleIndexes = useMemo(() => {
        if (!touchSelectedIndexes) return dragSelectedIndexes;
        const selected = new Array<boolean>(subtitles?.length ?? 0).fill(false);
        for (const index of touchSelectedIndexes) {
            if (index >= 0 && index < selected.length) selected[index] = true;
        }
        return selected;
    }, [dragSelectedIndexes, subtitles?.length, touchSelectedIndexes]);

    const { selectedToken: touchSelectedToken, clearSelectedToken: clearTouchSelectedToken } = useTouchSelectedToken({
        enabled: isMobile && hasSubtitles && !touchSelectedIndexes,
        scopeRef: containerRef,
    });
    const [tokenMenuAnchorEl, setTokenMenuAnchorEl] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (!touchSelectedToken) setTokenMenuAnchorEl(null);
    }, [touchSelectedToken]);
    const touchSelectedTokenStatusColors = touchSelectedToken
        ? playbackSettings.dictionaryTracks[touchSelectedToken.track]?.dictionaryTokenStatusColors
        : undefined;

    const subtitleListCustomization = effectiveSubtitleListCustomization(
        settings,
        !extension.installed || extension.supportsSubtitleListCustomization
    );
    const rowContext = useMemo<SubtitleRowContext>(
        () => ({
            compressed,
            showCopyButton: showCopyButton && subtitleListCustomization.showMiningButton,
            timestampDisplay: subtitleListCustomization.timestampDisplay,
            disabledSubtitleTracks,
            dictionaryTracks: playbackSettings.dictionaryTracks,
            richTextWindowRef,
            selectedSubtitleIndexes,
            highlightedJumpToSubtitleIndex,
            currentSubtitleIndexes,
            onClickSubtitle: handleClick,
            onCopySubtitle: handleCopy,
            onMouseOver,
            onMouseOut,
            lastScrollTimestampRef,
            userScrollActiveRef,
        }),
        [
            compressed,
            showCopyButton,
            subtitleListCustomization.showMiningButton,
            subtitleListCustomization.timestampDisplay,
            disabledSubtitleTracks,
            playbackSettings.dictionaryTracks,
            selectedSubtitleIndexes,
            highlightedJumpToSubtitleIndex,
            currentSubtitleIndexes,
            handleClick,
            handleCopy,
            onMouseOver,
            onMouseOut,
        ]
    );

    let subtitleContent: ReactNode | null = null;

    if (!subtitles || subtitles.length === 0) {
        if (!loading && displayHelp) {
            subtitleContent = (
                <div className={classes.noSubtitles}>
                    <Typography variant="h6">{displayHelp}</Typography>
                </div>
            );
        } else if (subtitles && subtitles.length === 0) {
            subtitleContent = (
                <div className={classes.noSubtitles}>
                    <Typography variant="h6">{t('landing.noSubtitles')}</Typography>
                </div>
            );
        }
    } else {
        subtitleContent = (
            <TableVirtuoso
                ref={virtuosoRef}
                scrollerRef={handleScrollerRef}
                data={subtitles}
                context={rowContext}
                components={subtitleTableComponents}
                itemContent={renderSubtitleRow}
                computeItemKey={computeSubtitleItemKey}
                rangeChanged={handleRangeChanged}
                style={{ height: '100%' }}
            />
        );
    }

    return (
        <Paper
            ref={containerRef}
            square
            className={`${classes.container} ${ASB_TOKEN_CONTAINER_CLASS}`}
            tabIndex={-1}
            style={{
                width: resizable ? width : 'auto',
                userSelect: isResizing || dragging ? 'none' : undefined,
            }}
        >
            {touchSelectedIndexes && (
                <SubtitleSelectionBar
                    selectedCount={touchSelectedIndexes.size}
                    mineLabel={t('action.mine')}
                    cancelLabel={t('action.cancel')}
                    onMine={handleMineTouchSelection}
                    onCancel={handleCancelTouchSelection}
                />
            )}
            {find.open && !touchSelectedIndexes && (
                <SubtitleFindBar
                    inputRef={find.inputRef}
                    query={find.query}
                    placeholder={t('action.findPlaceholder')}
                    resultsLabel={find.resultsLabel}
                    hasMatches={find.matches.length > 0}
                    onQueryChange={find.setQuery}
                    onNext={find.next}
                    onPrevious={find.previous}
                    onClose={find.close}
                />
            )}
            {subtitleContent}
            {touchSelectedToken && !touchSelectedIndexes && (
                <>
                    <IconButton
                        {...{ [ASB_TOKEN_ACTION_ATTRIBUTE]: '' }}
                        aria-label={touchSelectedToken.token}
                        onClick={(event) => setTokenMenuAnchorEl(event.currentTarget)}
                        sx={{
                            position: 'absolute',
                            right: 12,
                            bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
                            zIndex: 10,
                            backgroundColor: 'rgba(0, 0, 0, 0.72)',
                            color: '#fff',
                            '&:hover': { backgroundColor: 'rgba(0, 0, 0, 0.85)' },
                        }}
                    >
                        <LabelOutlinedIcon />
                    </IconButton>
                    <TokenStatusMenu
                        anchorEl={tokenMenuAnchorEl}
                        selectedToken={touchSelectedToken}
                        statusColors={touchSelectedTokenStatusColors}
                        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
                        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                        onClose={() => setTokenMenuAnchorEl(null)}
                        onMarkStatus={onMarkTokenStatus}
                        onToggleIgnored={onToggleTokenIgnored}
                        onActionComplete={clearTouchSelectedToken}
                    />
                </>
            )}
            {resizable && (
                <ResizeHandle isResizing={isResizing} onMouseDown={enableResize} onTouchStart={enableResize} />
            )}
        </Paper>
    );
}
