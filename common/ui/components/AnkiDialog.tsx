import { asbInfo } from '@project/common/log';
import {
    humanReadableTime,
    surroundingSubtitlesAroundInterval,
    subtitleIntersectsTimeInterval,
    joinSubtitles,
    extractText,
} from '@project/common/util';
import type { RefObject } from 'react';
import React, { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import makeStyles from '@mui/styles/makeStyles';
import type { SubtitleModel, CardModel, AnkiExportMode } from '@project/common';
import { useClampTimestampInterval } from '@project/common/ui/hooks/use-clamp-timestamp-interval';
import { MediaFragment } from '@project/common/media-fragment';
import type { AnkiSettings, Profile } from '@project/common/settings';
import { sortedAnkiFieldModels } from '@project/common/settings';
import { AudioClip } from '@project/common/audio-clip';
import Badge from '@mui/material/Badge';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import RestoreIcon from '@mui/icons-material/Restore';
import SettingsIcon from '@mui/icons-material/Settings';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import Slider from '@mui/material/Slider';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@project/common/ui/components/Tooltip';
import Typography from '@mui/material/Typography';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import DoneIcon from '@mui/icons-material/Done';
import ListField from '@project/common/ui/components/ListField';
import type { Anki, ExportParams } from '@project/common/integrations/anki';
import { isFirefox, isMacOs } from '@project/common/environment';
import SentenceField from '@project/common/ui/components/SentenceField';
import DefinitionField from '@project/common/ui/components/DefinitionField';
import WordField from '@project/common/ui/components/WordField';
import CustomField from '@project/common/ui/components/CustomField';
import AudioField from '@project/common/ui/components/AudioField';
import ImageField from '@project/common/ui/components/ImageField';
import ImageDialog from '@project/common/ui/components/ImageDialog';
import MiniProfileSelector from '@project/common/ui/components/MiniProfileSelector';
import Alert from '@mui/material/Alert';
import { isMobile } from 'react-device-detect';
import AnkiDialogButton from '@project/common/ui/components/AnkiDialogButton';
import type { Theme } from '@mui/material/styles';
import TutorialBubble from '@project/common/ui/components/TutorialBubble';
import AnkiDialogTutorialBubble from '@project/common/ui/components/AnkiDialogTutorialBubble';
import CardSelectView from '@project/common/ui/components/CardSelectView';
import MobileFullScreenDialog from '@project/common/ui/components/MobileFullScreenDialog';
import { buildExprContext, FieldMap, templatedCustomFieldSources } from '@project/common/custom-field-template';
import type { CustomFieldRenderSession, CustomFieldValue } from '@project/common/custom-field-template';
import { useRenderedCustomFields } from '@project/common/ui/hooks/use-rendered-custom-fields';
import { resolveCustomFieldValues, templatedCustomFieldOverrides } from '@project/common/ui/custom-field-values';

const quickSelectShortcut = isMacOs ? '⌘+⇧+Enter' : 'Alt+Shift+Enter';

const useStyles = makeStyles<Theme>((theme) => ({
    root: {
        '& .MuiTextField-root': {
            marginBottom: theme.spacing(1),
        },
    },
    title: {
        flexGrow: 1,
    },
    mediaField: {
        cursor: 'pointer',
        '& input': {
            cursor: 'pointer',
        },
    },
    rangeSelectSlider: {
        '& .MuiSlider-markLabel': {
            transform: 'translateX(-3%)',
            background: theme.palette.mode === 'dark' ? '#222' : '#ddd',
            borderRadius: theme.spacing(1),
            paddingLeft: theme.spacing(1),
            paddingRight: theme.spacing(1),
            color: theme.palette.text.disabled,
        },
        '& .MuiSlider-markLabelActive': {
            opacity: 1,
            color: theme.palette.text.primary,
        },
    },
}));

const boundaryIntervalSubtitleCountRadius = 1;
const boundaryIntervalSubtitleTimeRadius = 5000;

const boundaryIntervalFromCard = (subtitle: SubtitleModel, theSurroundingSubtitles: SubtitleModel[]) => {
    const { surroundingSubtitles: subtitlesToDisplay } = surroundingSubtitlesAroundInterval(
        theSurroundingSubtitles,
        subtitle.start,
        subtitle.end,
        boundaryIntervalSubtitleCountRadius,
        boundaryIntervalSubtitleTimeRadius
    );

    let min: number | null = null;
    let max: number | null = null;

    for (const s of subtitlesToDisplay ?? []) {
        if (min === null || s.start < min) {
            min = s.start;
        }

        if (max === null || s.end > max) {
            max = s.end;
        }
    }

    return min !== null && max !== null && [min, max];
};

type Mark = {
    value: number;
    label: string;
};

const sliderMarksFromCard = (
    surroundingSubtitles: SubtitleModel[],
    boundary: number[] | undefined
): Mark[] | undefined => {
    // A card whose surrounding subtitles collapse to a single subtitle has no boundary, and so no slider.
    if (boundary === undefined) {
        return undefined;
    }

    const seenTimestamps: any = {};

    return surroundingSubtitles
        .filter((s) => s.text.trim() !== '' || s.textImage !== undefined)
        .map((s) => {
            if (s.start in seenTimestamps) {
                return null;
            }

            seenTimestamps[s.start] = true;

            return {
                value: s.start,
                label: `${s.text.trim().substring(0, Math.min(s.text.length, 3))}...`,
            };
        })
        .filter((mark: Mark | null) => mark !== null)
        .filter((mark: Mark | null) => mark!.value >= boundary[0] && mark!.value <= boundary[1]);
};

const sliderValueLabelFormat = (ms: number) => {
    return humanReadableTime(ms, true);
};

interface ValueLabelComponentProps {
    children: React.ReactElement;
    open: boolean;
    value: number;
}

const ValueLabelComponent = ({ children, open, value }: ValueLabelComponentProps) => {
    return (
        <Tooltip open={open} enterTouchDelay={0} placement="top" title={value}>
            {children}
        </Tooltip>
    );
};

enum TutorialStep {
    dialog = 1,
    wordField = 2,
    configure = 3,
    export = 4,
}

export interface AnkiDialogState {
    text: string;
    subtitle: SubtitleModel;
    surroundingSubtitles: SubtitleModel[];
    definition: string;
    word: string;
    source: string;
    url: string;
    track1: string;
    track2: string;
    track3: string;
    customFieldValues: { [key: string]: string };
    customFieldOverrides: { [key: string]: string };
    lastAppliedTimestampIntervalToText?: number[];
    lastAppliedTimestampIntervalToAudio?: number[];
    initialTimestampInterval?: number[];
    timestampBoundaryInterval?: number[];
    timestampInterval?: number[];
}

interface AnkiDialogProps {
    open: boolean;
    disabled: boolean;
    card: CardModel;
    onProceed: (params: ExportParams) => Promise<void>;
    onRerecord?: () => void;
    onCancel: () => void;
    onOpenSettings?: () => void;
    onCopyImageToClipboard: (blob: Blob) => void;
    settings: AnkiSettings;
    anki: Anki;
    source?: string;
    initialTimestampInterval?: number[];
    timestampBoundaryInterval?: number[];
    timestampInterval?: number[];
    lastAppliedTimestampIntervalToText?: number[];
    lastAppliedTimestampIntervalToAudio?: number[];
    stateRef?: RefObject<AnkiDialogState | undefined>;
    initialCardSelectDialogOpen?: boolean;
    openCardSelectDialogActionRef?: RefObject<(() => void) | undefined>;
    mp3Encoder: (blob: Blob, extension: string) => Promise<Blob>;
    profiles?: Profile[];
    activeProfile?: string;
    onSetActiveProfile?: (profile: string | undefined) => void;
    lastSelectedExportMode?: AnkiExportMode;
    showQuickSelectFtue?: boolean;
    onDismissShowQuickSelectFtue?: () => void;
    inTutorial?: boolean;
    /** Owned by the host, one per mined card. */
    customFieldSession: CustomFieldRenderSession;
}

const AnkiDialog = ({
    open,
    disabled,
    card,
    onProceed,
    onCancel,
    onOpenSettings,
    onRerecord,
    onCopyImageToClipboard,
    settings,
    anki,
    source: initialSource,
    timestampInterval: initialSelectedTimestampInterval,
    timestampBoundaryInterval: forceTimestampBoundaryInterval,
    initialTimestampInterval: forceInitialTimestampInterval,
    lastAppliedTimestampIntervalToText: initialLastAppliedTimestampIntervalToText,
    lastAppliedTimestampIntervalToAudio: initialLastAppliedTimestampIntervalToAudio,
    stateRef,
    initialCardSelectDialogOpen,
    openCardSelectDialogActionRef,
    mp3Encoder,
    profiles,
    activeProfile,
    onSetActiveProfile,
    lastSelectedExportMode,
    showQuickSelectFtue,
    onDismissShowQuickSelectFtue,
    inTutorial,
    customFieldSession,
}: AnkiDialogProps) => {
    const classes = useStyles();
    const [definition, setDefinition] = useState<string>('');
    const [text, setText] = useState<string>('');
    const [word, setWord] = useState<string>('');
    const [source, setSource] = useState<string>('');
    const [tags, setTags] = useState<string[]>(settings.tags);
    const [url, setUrl] = useState<string>(card.url ?? '');
    const [track1, setTrack1] = useState<string>('');
    const [track2, setTrack2] = useState<string>('');
    const [track3, setTrack3] = useState<string>('');
    const [customFieldValues, setCustomFieldValues] = useState<FieldMap<string>>(() => FieldMap.empty());
    const [customFieldOverrides, setCustomFieldOverrides] = useState<FieldMap<string>>(() =>
        FieldMap.fromRecord(card.customFieldOverrides)
    );
    const [timestampInterval, setTimestampInterval] = useState<number[]>();
    const [selectedSubtitles, setSelectedSubtitles] = useState<SubtitleModel[]>([]);
    const [initialTimestampInterval, setInitialTimestampInterval] = useState<number[]>();
    const [initialTimestampBoundaryInterval, setInitialTimestampBoundaryInterval] = useState<number[]>();
    const [timestampBoundaryInterval, setTimestampBoundaryInterval] = useState<number[]>();
    const [timestampMarks, setTimestampMarks] = useState<Mark[]>();
    const [lastAppliedTimestampIntervalToText, setLastAppliedTimestampIntervalToText] = useState<number[]>();
    const [lastAppliedTimestampIntervalToAudio, setLastAppliedTimestampIntervalToAudio] = useState<number[]>();
    const [width, setWidth] = useState<number>(0);
    const [audioClip, setAudioClip] = useState<AudioClip>();
    const [ankiIsAvailable, setAnkiIsAvailable] = useState<boolean>(true);
    const [imageDialogOpen, setImageDialogOpen] = useState<boolean>(false);
    const [cardSelectDialogOpen, setCardSelectDialogOpen] = useState<boolean>(initialCardSelectDialogOpen ?? false);
    const [selectedNoteIdsToUpdate, setSelectedNoteIdsToUpdate] = useState<number[]>();
    const [image, setImage] = useState<MediaFragment>();
    const [imageTimestampInterval, setImageTimestampInterval] = useState<number[]>();
    const dialogRef = useRef<HTMLDivElement>(undefined);
    const dialogRefCallback = useCallback((element: HTMLDivElement) => {
        dialogRef.current = element;
        setWidth(element?.getBoundingClientRect().width ?? 0);
    }, []);
    const { t } = useTranslation();

    // An empty template means the field is manual. Older settings and imports can
    // contain one.
    const templatedCustomFields = useMemo(
        () => templatedCustomFieldSources(settings.customAnkiFieldSettings, settings.customAnkiFields),
        [settings.customAnkiFieldSettings, settings.customAnkiFields]
    );
    const fieldTemplateContext = useMemo(
        () =>
            buildExprContext({
                card,
                text,
                word,
                definition,
                source,
                url,
                track1,
                track2,
                track3,
                deck: settings.deck,
                noteType: settings.noteType,
            }),
        [card, text, word, definition, source, url, track1, track2, track3, settings.deck, settings.noteType]
    );
    const activeCustomFieldOverrides = useMemo(
        () => templatedCustomFieldOverrides(customFieldOverrides, templatedCustomFields),
        [customFieldOverrides, templatedCustomFields]
    );
    const templatesToRender = useMemo(
        () => templatedCustomFields.filter((_, name) => !activeCustomFieldOverrides.has(name)),
        [templatedCustomFields, activeCustomFieldOverrides]
    );
    const renderedCustomFields = useRenderedCustomFields({
        session: customFieldSession,
        templates: templatesToRender,
        context: fieldTemplateContext,
    });
    const renderedFieldValues = useMemo(
        () =>
            FieldMap.fromEntries(
                Object.entries(renderedCustomFields.fields).map(([name, field]) => [name, field.value] as const)
            ),
        [renderedCustomFields.fields]
    );
    const resolvedCustomFieldValues = useMemo(
        () =>
            resolveCustomFieldValues(
                customFieldValues,
                activeCustomFieldOverrides,
                renderedFieldValues,
                templatedCustomFields
            ),
        [customFieldValues, activeCustomFieldOverrides, renderedFieldValues, templatedCustomFields]
    );
    useEffect(() => {
        setCustomFieldOverrides((overrides) => templatedCustomFieldOverrides(overrides, templatedCustomFields));
    }, [templatedCustomFields]);
    const buildExportParams = useCallback(
        (mode: AnkiExportMode, noteId?: number): ExportParams => {
            // Built at click time, not in a memo, so the session's current context
            // is captured even if no render has committed yet.
            let exportCustomFieldValues = FieldMap.fromEntries<string | CustomFieldValue>(customFieldValues.entries());

            for (const name of templatedCustomFields.keys()) {
                const override = activeCustomFieldOverrides.get(name);
                const value = override !== undefined ? override : customFieldSession.value(name);

                exportCustomFieldValues = exportCustomFieldValues.with(name, value);
            }

            return {
                text,
                track1,
                track2,
                track3,
                definition,
                audioClip,
                image,
                word,
                source,
                url,
                customFieldValues: exportCustomFieldValues.toRecord(),
                tags,
                mode,
                noteId,
            };
        },
        [
            text,
            track1,
            track2,
            track3,
            definition,
            audioClip,
            image,
            word,
            source,
            url,
            customFieldValues,
            activeCustomFieldOverrides,
            templatedCustomFields,
            customFieldSession,
            tags,
        ]
    );

    if (stateRef) {
        stateRef.current = {
            text,
            subtitle: card.subtitle,
            surroundingSubtitles: card.surroundingSubtitles,
            definition,
            word,
            source,
            url,
            track1,
            track2,
            track3,
            customFieldValues: resolvedCustomFieldValues.toRecord(),
            customFieldOverrides: activeCustomFieldOverrides.toRecord(),
            initialTimestampInterval,
            timestampBoundaryInterval,
            lastAppliedTimestampIntervalToText,
            lastAppliedTimestampIntervalToAudio,
            timestampInterval,
        };
    }

    const textForTimestampInterval = useCallback(
        (timestampInterval: number[], track?: number) => {
            return joinSubtitles(
                card.surroundingSubtitles
                    .filter((s) => subtitleIntersectsTimeInterval(s, timestampInterval))
                    .filter((s) => track === undefined || s.track === track)
            );
        },
        [card.surroundingSubtitles]
    );

    const {
        text: initialText,
        definition: initialDefinition,
        word: initialWord,
        customFieldValues: initialCustomFieldValues,
        customFieldOverrides: initialCustomFieldOverrides,
    } = card;

    const customAnkiFieldSettingsRef = useRef(settings.customAnkiFieldSettings);

    useEffect(() => {
        customAnkiFieldSettingsRef.current = settings.customAnkiFieldSettings;
    }, [settings.customAnkiFieldSettings]);

    useEffect(() => {
        setText(initialText ?? extractText(card.subtitle, card.surroundingSubtitles) ?? '');
        setDefinition(initialDefinition ?? '');
        setWord(initialWord ?? '');
        setSource(initialSource ?? `${card.subtitleFileName} (${humanReadableTime(card.subtitle.start)})`);
        setUrl(card.url ?? '');
        setTrack1(extractText(card.subtitle, card.surroundingSubtitles, 0));
        setTrack2(extractText(card.subtitle, card.surroundingSubtitles, 1));
        setTrack3(extractText(card.subtitle, card.surroundingSubtitles, 2));
        // Manual fields keep restored values; overrides only apply to templated fields.
        const isTemplated = (name: string) => {
            const settings = customAnkiFieldSettingsRef.current;
            const template = Object.hasOwn(settings, name) ? settings[name]?.template : undefined;

            return (template ?? '').trim() !== '';
        };

        setCustomFieldValues(FieldMap.fromRecord(initialCustomFieldValues).filter((_, name) => !isTemplated(name)));
        setCustomFieldOverrides(
            FieldMap.fromRecord(initialCustomFieldOverrides).filter((_, name) => isTemplated(name))
        );
    }, [
        card.subtitle,
        card.surroundingSubtitles,
        card.url,
        card.subtitleFileName,
        initialText,
        initialSource,
        initialDefinition,
        initialWord,
        initialCustomFieldValues,
        initialCustomFieldOverrides,
    ]);

    useEffect(() => {
        anki.version()
            .then(() => {
                setAnkiIsAvailable(true);
            })
            .catch(() => {
                setAnkiIsAvailable(false);
            });
    }, [anki]);

    useEffect(() => {
        setTags(settings.tags);
    }, [settings.tags]);

    useEffect(() => {
        const timestampInterval = initialSelectedTimestampInterval || [card.subtitle.start, card.subtitle.end];
        const timestampBoundaryInterval =
            boundaryIntervalFromCard(card.subtitle, card.surroundingSubtitles) || undefined;
        const timestampMarks = sliderMarksFromCard(card.surroundingSubtitles, timestampBoundaryInterval);
        const selectedSubtitles =
            timestampInterval === undefined
                ? []
                : card.surroundingSubtitles.filter((s) => subtitleIntersectsTimeInterval(s, timestampInterval));
        setText(initialText ?? joinSubtitles(selectedSubtitles));
        const trackText = (track: number) => joinSubtitles(selectedSubtitles.filter((s) => s.track === track));
        setTrack1(trackText(0));
        setTrack2(trackText(1));
        setTrack3(trackText(2));
        setTimestampInterval(timestampInterval);
        setSelectedSubtitles(selectedSubtitles);
        setInitialTimestampInterval(forceInitialTimestampInterval || timestampInterval);
        setLastAppliedTimestampIntervalToText(initialLastAppliedTimestampIntervalToText || timestampInterval);
        setLastAppliedTimestampIntervalToAudio(initialLastAppliedTimestampIntervalToAudio || timestampInterval);
        setTimestampBoundaryInterval(forceTimestampBoundaryInterval || timestampBoundaryInterval);
        setInitialTimestampBoundaryInterval(timestampBoundaryInterval);
        setTimestampMarks(timestampMarks);
    }, [
        card.subtitle,
        card.surroundingSubtitles,
        initialText,
        forceInitialTimestampInterval,
        initialSelectedTimestampInterval,
        forceTimestampBoundaryInterval,
        initialLastAppliedTimestampIntervalToText,
        initialLastAppliedTimestampIntervalToAudio,
    ]);

    const initialAudioClip = useMemo(
        () =>
            AudioClip.fromCard(
                card,
                settings.audioPaddingStart,
                settings.audioPaddingEnd,
                settings.recordWithAudioPlayback
            ),
        [card, settings.audioPaddingStart, settings.audioPaddingEnd, settings.recordWithAudioPlayback]
    );

    const clampTimestampInterval = useClampTimestampInterval({
        open,
        audioClip: initialAudioClip,
        source: card.audio ? undefined : card.file?.transcodedAudio,
    });
    const boundedInterval = timestampBoundaryInterval && clampTimestampInterval(timestampBoundaryInterval);
    const sliderBoundaryInterval =
        boundedInterval && boundedInterval[0] < boundedInterval[1] ? boundedInterval : undefined;
    const sliderInterval = timestampInterval && clampTimestampInterval(timestampInterval);

    useEffect(() => {
        if (!initialAudioClip) {
            setAudioClip(undefined);
            return;
        }

        let newAudioClip = initialAudioClip;

        if (settings.preferMp3) {
            newAudioClip = newAudioClip.toEncoded(mp3Encoder, 'mp3');
        }

        if (lastAppliedTimestampIntervalToAudio) {
            newAudioClip = newAudioClip.slice(
                Math.max(0, Math.round(lastAppliedTimestampIntervalToAudio[0]) - settings.audioPaddingStart),
                Math.round(lastAppliedTimestampIntervalToAudio[1]) + settings.audioPaddingEnd
            );
        }

        setAudioClip(newAudioClip);
    }, [
        mp3Encoder,
        initialAudioClip,
        settings.preferMp3,
        lastAppliedTimestampIntervalToAudio,
        settings.audioPaddingStart,
        settings.audioPaddingEnd,
    ]);

    const handlePlayAudio = useCallback(
        async (e: React.MouseEvent<HTMLDivElement>) => {
            if (audioClip?.error !== undefined) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();
            audioClip!.play().catch((error) => asbInfo('anki/ui', error));
        },
        [audioClip]
    );

    const handleCustomFieldChange = useCallback((customFieldName: string, value: string) => {
        setCustomFieldValues((customFieldValues) => customFieldValues.with(customFieldName, value));
    }, []);

    const handleCustomFieldOverrideChange = useCallback((customFieldName: string, value: string) => {
        setCustomFieldOverrides((customFieldOverrides) => customFieldOverrides.with(customFieldName, value));
    }, []);

    const handleCustomFieldOverrideClear = useCallback((customFieldName: string) => {
        setCustomFieldOverrides((customFieldOverrides) => customFieldOverrides.without(customFieldName));
    }, []);

    useEffect(() => {
        if (!open) {
            return;
        }

        setImage((previousImage) => {
            previousImage?.dispose();
            const image = MediaFragment.fromCard(
                card,
                settings.maxImageWidth,
                settings.maxImageHeight,
                settings.mediaFragmentFormat,
                settings.mediaFragmentTrimStart,
                settings.mediaFragmentTrimEnd,
                settings.mediaFragmentMaxClipLength,
                settings.trimBlackBars
            );

            setImageTimestampInterval(
                image?.extension === 'webm' && image.endTimestamp !== undefined
                    ? [image.timestamp, image.endTimestamp]
                    : undefined
            );

            return image;
        });
    }, [
        card,
        open,
        settings.maxImageWidth,
        settings.maxImageHeight,
        settings.mediaFragmentFormat,
        settings.mediaFragmentTrimStart,
        settings.mediaFragmentTrimEnd,
        settings.mediaFragmentMaxClipLength,
        settings.trimBlackBars,
    ]);

    useEffect(() => {
        if (!open && image) {
            image.dispose();
            setImage(undefined);
        }
    }, [open, image]);

    const handleViewImage = useCallback(
        async (e: React.MouseEvent<HTMLDivElement>) => {
            if (image?.error !== undefined) {
                return;
            }

            e.preventDefault();
            e.stopPropagation();
            setImageDialogOpen(true);
        },
        [image]
    );

    const handleCloseImageDialog = useCallback(() => setImageDialogOpen(false), []);

    const handleImageTimestampChange = useCallback((timestamp: number) => {
        setImage((image) => {
            if (!image) {
                return;
            }

            return image.atTimestamp(timestamp);
        });
    }, []);

    const handleImageTimestampIntervalChange = useCallback(
        (newTimestampInterval: number[]) => {
            const file = card.file;

            if (settings.mediaFragmentFormat !== 'webm' || !file) {
                return;
            }

            setImageTimestampInterval(newTimestampInterval);

            setImage((previousImage) => {
                previousImage?.dispose();
                return MediaFragment.fromWebmFile(
                    file,
                    newTimestampInterval[0],
                    newTimestampInterval[1],
                    settings.maxImageWidth,
                    settings.maxImageHeight
                );
            });
        },
        [card.file, settings.maxImageWidth, settings.maxImageHeight, settings.mediaFragmentFormat]
    );

    const applyTimestampIntervalToTrack = useCallback(
        (
            newTimestampInterval: number[],
            currentText: string,
            changeText: (newText: string) => void,
            track?: number,
            force?: boolean
        ) => {
            const expectedUnchangedText =
                lastAppliedTimestampIntervalToText === undefined
                    ? undefined
                    : textForTimestampInterval(lastAppliedTimestampIntervalToText, track);

            if (force || expectedUnchangedText === undefined || currentText.trim() === expectedUnchangedText.trim()) {
                const newText = textForTimestampInterval(newTimestampInterval, track);
                changeText(newText);
            }
        },
        [textForTimestampInterval, lastAppliedTimestampIntervalToText]
    );

    const applyTimestampIntervalToAllTracks = useCallback(
        (newTimestampInterval: number[], force?: boolean) => {
            applyTimestampIntervalToTrack(newTimestampInterval, text, setText, undefined, force);
            applyTimestampIntervalToTrack(newTimestampInterval, track1, setTrack1, 0, force);
            applyTimestampIntervalToTrack(newTimestampInterval, track2, setTrack2, 1, force);
            applyTimestampIntervalToTrack(newTimestampInterval, track3, setTrack3, 2, force);
        },
        [applyTimestampIntervalToTrack, text, track1, track2, track3]
    );

    const handleApplyTimestampIntervalToText = useCallback(() => {
        if (timestampInterval === undefined) {
            return;
        }

        applyTimestampIntervalToAllTracks(timestampInterval, true);
        setLastAppliedTimestampIntervalToText(timestampInterval);
    }, [applyTimestampIntervalToAllTracks, timestampInterval]);

    const handleTimestampIntervalChange = useCallback(
        (_: unknown, newValue: number | number[]) => {
            const newTimestampInterval = clampTimestampInterval(newValue as number[]);
            setTimestampInterval(newTimestampInterval);
            const selectedSubtitles = card.surroundingSubtitles.filter((s) =>
                subtitleIntersectsTimeInterval(s, newTimestampInterval)
            );
            setSelectedSubtitles(selectedSubtitles);
            applyTimestampIntervalToAllTracks(newTimestampInterval);
            setLastAppliedTimestampIntervalToText(newTimestampInterval);

            if (onRerecord === undefined && audioClip?.isSliceable() === true) {
                setLastAppliedTimestampIntervalToAudio(newTimestampInterval);
            }
        },
        [card.surroundingSubtitles, audioClip, onRerecord, applyTimestampIntervalToAllTracks, clampTimestampInterval]
    );

    const handleResetTimestampInterval = useCallback(() => {
        if (!initialTimestampBoundaryInterval) {
            return;
        }

        const resetInterval = initialTimestampInterval && clampTimestampInterval(initialTimestampInterval);
        const selectedSubtitles =
            resetInterval === undefined
                ? []
                : card.surroundingSubtitles.filter((s) => subtitleIntersectsTimeInterval(s, resetInterval));
        setSelectedSubtitles(selectedSubtitles);
        setTimestampInterval(resetInterval);
        setTimestampBoundaryInterval(initialTimestampBoundaryInterval);
        setTimestampMarks(sliderMarksFromCard(card.surroundingSubtitles, initialTimestampBoundaryInterval));

        if (resetInterval !== undefined) {
            applyTimestampIntervalToAllTracks(resetInterval, true);
            setLastAppliedTimestampIntervalToText(resetInterval);
        }
    }, [
        initialTimestampInterval,
        initialTimestampBoundaryInterval,
        card.surroundingSubtitles,
        applyTimestampIntervalToAllTracks,
        clampTimestampInterval,
    ]);

    const handleZoomInTimestampInterval = useCallback(() => {
        if (!timestampBoundaryInterval || !timestampInterval) {
            return;
        }

        const boundary = clampTimestampInterval(timestampBoundaryInterval);
        const interval = clampTimestampInterval(timestampInterval);
        const newMin = (boundary[0] + interval[0]) / 2;
        const newMax = (boundary[1] + interval[1]) / 2;
        const newTimestampBoundaryInterval = [newMin, newMax];
        setTimestampBoundaryInterval(newTimestampBoundaryInterval);
        setTimestampMarks(sliderMarksFromCard(card.surroundingSubtitles, newTimestampBoundaryInterval));
    }, [timestampBoundaryInterval, timestampInterval, card.surroundingSubtitles, clampTimestampInterval]);

    const handleZoomOutTimestampInterval = useCallback(() => {
        if (!timestampBoundaryInterval || !timestampInterval) {
            return;
        }

        const boundary = clampTimestampInterval(timestampBoundaryInterval);
        const interval = clampTimestampInterval(timestampInterval);
        const currentLength = boundary[1] - boundary[0];
        const minimumChange = currentLength / 4;
        const newMin = Math.max(0, Math.min(boundary[0] - minimumChange, 2 * boundary[0] - interval[0]));
        const newMax = Math.max(boundary[1] + minimumChange, 2 * boundary[1] - interval[1]);
        const newTimestampBoundaryInterval = clampTimestampInterval([newMin, newMax]);
        setTimestampBoundaryInterval(newTimestampBoundaryInterval);
        setTimestampMarks(sliderMarksFromCard(card.surroundingSubtitles, newTimestampBoundaryInterval));
    }, [timestampBoundaryInterval, timestampInterval, card.surroundingSubtitles, clampTimestampInterval]);

    const handleCopyImageToClipboard = useCallback(
        async (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
            e.stopPropagation();

            if (!image) {
                return;
            }

            if (image.animated) {
                return;
            }

            onCopyImageToClipboard(await image.pngBlob());
        },
        [image, onCopyImageToClipboard]
    );

    const disableApplyTextSelection = card.surroundingSubtitles.filter((s) => s.text.trim() !== '').length === 0;
    const ankiFieldModels = sortedAnkiFieldModels(settings);
    const hasHiddenCustomFieldError = Object.entries(renderedCustomFields.fields).some(
        ([name, field]) =>
            Object.hasOwn(settings.customAnkiFields, name) &&
            Boolean(settings.customAnkiFields[name]) &&
            Object.hasOwn(settings.customAnkiFieldSettings, name) &&
            settings.customAnkiFieldSettings[name]?.display === false &&
            field.diagnostics.some((diagnostic) => diagnostic.severity === 'error')
    );

    useEffect(() => {
        if (!open) {
            audioClip?.stop();
        }
        return () => audioClip?.stop();
    }, [open, audioClip]);

    const handleSentenceTextChange = useCallback((text: string) => {
        setText(text);
        setLastAppliedTimestampIntervalToText(undefined);
    }, []);

    const handleTrack1TextChange = useCallback((text: string) => {
        setTrack1(text);
        setLastAppliedTimestampIntervalToText(undefined);
    }, []);

    const handleTrack2TextChange = useCallback((text: string) => {
        setTrack2(text);
        setLastAppliedTimestampIntervalToText(undefined);
    }, []);

    const handleTrack3TextChange = useCallback((text: string) => {
        setTrack3(text);
        setLastAppliedTimestampIntervalToText(undefined);
    }, []);

    const updateSpecificButtonRef = useRef<HTMLButtonElement | null>(null);
    const updateLastButtonRef = useRef<HTMLButtonElement | null>(null);
    const openInAnkiButtonRef = useRef<HTMLButtonElement | null>(null);
    const exportButtonRef = useRef<HTMLButtonElement | null>(null);
    const lastSelectedExportModeRef = useRef<AnkiExportMode>(undefined);
    lastSelectedExportModeRef.current = lastSelectedExportMode;
    const [focusedAction, setFocusedAction] = useState<AnkiExportMode>();

    const focusedButton = () => {
        const activeElement = document.activeElement;

        if (!activeElement) {
            return undefined;
        }

        for (const buttonRef of [exportButtonRef, openInAnkiButtonRef, updateLastButtonRef]) {
            if (buttonRef.current === activeElement) {
                return buttonRef.current;
            }
        }

        return undefined;
    };

    const focusOnPreferredAction = useCallback(() => {
        const preferredExportMode = lastSelectedExportModeRef.current;

        if (preferredExportMode === undefined) {
            return;
        }

        setFocusedAction(preferredExportMode);
    }, []);

    const handleActionBlur = useCallback(() => setFocusedAction(undefined), []);

    useEffect(() => {
        if (open && !disabled) {
            focusOnPreferredAction();
        }
    }, [open, disabled, focusOnPreferredAction]);

    const handleProceed = useCallback(
        async (mode: AnkiExportMode, noteIds?: number[]) => {
            if (mode === 'updateSpecific') {
                for (const noteId of noteIds ?? []) {
                    await onProceed(buildExportParams(mode, noteId));
                }
            } else {
                void onProceed(buildExportParams(mode));
            }
        },
        [buildExportParams, onProceed]
    );

    const handleOpenInAnki = useCallback(() => handleProceed('gui'), [handleProceed]);
    const handleUpdateLastCard = useCallback(() => handleProceed('updateLast'), [handleProceed]);
    const handleUpdateSelectedCards = useCallback(
        async (noteIds: number[]) => {
            await handleProceed('updateSpecific', noteIds);
            setCardSelectDialogOpen(false);
        },
        [handleProceed]
    );
    const handleExport = useCallback(() => handleProceed('default'), [handleProceed]);

    useEffect(() => {
        const listener = (e: KeyboardEvent) => {
            if ((e.metaKey || e.altKey) && e.shiftKey) {
                if (e.key === 'Enter') {
                    const focused = focusedButton();
                    if (focused === undefined) {
                        focusOnPreferredAction();
                    } else {
                        focused?.click();
                    }
                }
            }
        };
        document.addEventListener('keydown', listener);
        return () => document.removeEventListener('keydown', listener);
    }, [focusOnPreferredAction]);

    const openCardSelectDialog = useCallback(() => setCardSelectDialogOpen(true), []);

    if (openCardSelectDialogActionRef) {
        openCardSelectDialogActionRef.current = openCardSelectDialog;
    }

    const [tutorialStep, setTutorialStep] = useState<TutorialStep>(TutorialStep.dialog);
    const effectiveInTutorial = inTutorial && !cardSelectDialogOpen && !imageDialogOpen;

    return (
        <>
            <MobileFullScreenDialog
                open={open}
                disableRestoreFocus
                disableEnforceFocus
                fullWidth
                maxWidth="sm"
                fullScreen={isMobile}
                onClose={onCancel}
            >
                <Toolbar>
                    <AnkiDialogTutorialBubble
                        disabled={!effectiveInTutorial}
                        onConfirm={() => setTutorialStep(TutorialStep.wordField)}
                        show={tutorialStep === TutorialStep.dialog}
                    >
                        <Typography variant="h6" className={classes.title}>
                            {t('ankiDialog.title')}
                        </Typography>
                    </AnkiDialogTutorialBubble>
                    {profiles !== undefined && onSetActiveProfile && (
                        <MiniProfileSelector
                            profiles={profiles}
                            activeProfile={activeProfile}
                            onSetActiveProfile={onSetActiveProfile}
                        />
                    )}
                    {onOpenSettings && (
                        <TutorialBubble
                            placement="bottom"
                            disabled={!effectiveInTutorial}
                            show={tutorialStep === TutorialStep.configure}
                            text={t('ftue.configureAnki')}
                            onConfirm={() => setTutorialStep(TutorialStep.export)}
                        >
                            <IconButton
                                edge="end"
                                onClick={() => {
                                    if (tutorialStep === TutorialStep.configure) {
                                        setTutorialStep(TutorialStep.export);
                                    }

                                    onOpenSettings();
                                }}
                            >
                                <Badge
                                    invisible={ankiIsAvailable && !hasHiddenCustomFieldError}
                                    badgeContent={'!'}
                                    color="error"
                                >
                                    <SettingsIcon />
                                </Badge>
                            </IconButton>
                        </TutorialBubble>
                    )}
                    {onCancel && (
                        <IconButton edge="end" onClick={onCancel}>
                            <CloseIcon />
                        </IconButton>
                    )}
                </Toolbar>
                <DialogContent ref={dialogRefCallback}>
                    <form className={classes.root}>
                        {ankiFieldModels.map((model) => {
                            const key = model.custom ? `custom_${model.key}` : `standard_${model.key}`;

                            return (
                                <React.Fragment key={key}>
                                    {!model.custom && model.key === 'sentence' && model.field.display && (
                                        <SentenceField
                                            text={text}
                                            label={t('ankiDialog.sentence')}
                                            width={width}
                                            onChangeText={handleSentenceTextChange}
                                            selectedSubtitles={selectedSubtitles}
                                        />
                                    )}
                                    {!model.custom && model.key === 'definition' && model.field.display && (
                                        <DefinitionField text={definition} onTextChange={setDefinition} />
                                    )}
                                    {!model.custom && model.key === 'word' && model.field.display && (
                                        <WordField
                                            anki={anki}
                                            disabled={disabled}
                                            text={word}
                                            onText={setWord}
                                            wordField={settings.wordField}
                                            disableTutorial={!effectiveInTutorial}
                                            showTutorial={tutorialStep === TutorialStep.wordField}
                                            onConfirmTutorial={() => setTutorialStep(TutorialStep.configure)}
                                        />
                                    )}
                                    {image && !model.custom && model.key === 'image' && model.field.display && (
                                        <ImageField
                                            onViewImage={handleViewImage}
                                            image={image}
                                            onCopyImageToClipboard={handleCopyImageToClipboard}
                                            copyEnabled={!isFirefox}
                                        />
                                    )}
                                    {audioClip && !model.custom && model.key === 'audio' && model.field.display && (
                                        <AudioField
                                            audioClip={audioClip}
                                            timestampIntervalSelectionNotApplied={
                                                timestampInterval?.[0] !== lastAppliedTimestampIntervalToAudio?.[0] ||
                                                timestampInterval?.[1] !== lastAppliedTimestampIntervalToAudio?.[1]
                                            }
                                            onRerecord={onRerecord}
                                            onPlayAudio={handlePlayAudio}
                                        />
                                    )}
                                    {!model.custom && model.key === 'source' && model.field.display && (
                                        <TextField
                                            variant="filled"
                                            color="primary"
                                            fullWidth
                                            label={t('ankiDialog.source')}
                                            value={source}
                                            onChange={(e) => setSource(e.target.value)}
                                        />
                                    )}
                                    {!model.custom && model.key === 'url' && model.field.display && card.url && (
                                        <TextField
                                            variant="filled"
                                            color="primary"
                                            fullWidth
                                            label={t('ankiDialog.url')}
                                            value={url}
                                            onChange={(e) => setUrl(e.target.value)}
                                        />
                                    )}
                                    {!model.custom && model.key === 'track1' && model.field.display && (
                                        <SentenceField
                                            text={track1}
                                            label={t('ankiDialog.track1')}
                                            width={width}
                                            onChangeText={handleTrack1TextChange}
                                            selectedSubtitles={selectedSubtitles.filter((s) => s.track === 0)}
                                        />
                                    )}
                                    {!model.custom && model.key === 'track2' && model.field.display && (
                                        <SentenceField
                                            text={track2}
                                            label={t('ankiDialog.track2')}
                                            width={width}
                                            onChangeText={handleTrack2TextChange}
                                            selectedSubtitles={selectedSubtitles.filter((s) => s.track === 1)}
                                        />
                                    )}
                                    {!model.custom && model.key === 'track3' && model.field.display && (
                                        <SentenceField
                                            text={track3}
                                            label={t('ankiDialog.track3')}
                                            width={width}
                                            onChangeText={handleTrack3TextChange}
                                            selectedSubtitles={selectedSubtitles.filter((s) => s.track === 2)}
                                        />
                                    )}
                                    {model.custom && model.field.display && (
                                        <CustomField
                                            name={model.key}
                                            text={resolvedCustomFieldValues.get(model.key) ?? ''}
                                            pending={renderedCustomFields.pending[model.key] === true}
                                            diagnostics={renderedCustomFields.fields[model.key]?.diagnostics}
                                            unresolved={renderedCustomFields.fields[model.key]?.unresolved}
                                            deferred={renderedCustomFields.deferred[model.key] === true}
                                            onGenerate={() => renderedCustomFields.forceRender(model.key)}
                                            overrideValue={activeCustomFieldOverrides.get(model.key)}
                                            onOverrideChange={
                                                templatedCustomFields.has(model.key)
                                                    ? (value) => handleCustomFieldOverrideChange(model.key, value)
                                                    : undefined
                                            }
                                            onOverrideClear={
                                                templatedCustomFields.has(model.key)
                                                    ? () => handleCustomFieldOverrideClear(model.key)
                                                    : undefined
                                            }
                                            onTextChange={handleCustomFieldChange}
                                        />
                                    )}
                                </React.Fragment>
                            );
                        })}
                        <ListField
                            variant="filled"
                            label="Tags"
                            helperText={t('ankiDialog.tagList')}
                            fullWidth
                            color="primary"
                            items={tags}
                            onItemsChange={setTags}
                        />
                        {sliderInterval && sliderBoundaryInterval && timestampMarks && (
                            <Grid container direction="row">
                                <Grid item style={{ flexGrow: 1 }}>
                                    <Slider
                                        slots={{ valueLabel: ValueLabelComponent }}
                                        value={sliderInterval}
                                        valueLabelFormat={sliderValueLabelFormat}
                                        onChange={handleTimestampIntervalChange}
                                        min={sliderBoundaryInterval[0]}
                                        max={sliderBoundaryInterval[1]}
                                        marks={timestampMarks.filter(
                                            (mark) =>
                                                mark.value >= sliderBoundaryInterval[0] &&
                                                mark.value <= sliderBoundaryInterval[1]
                                        )}
                                        step={1}
                                        valueLabelDisplay="auto"
                                        className={classes.rangeSelectSlider}
                                        color="primary"
                                    />
                                </Grid>
                                <Grid item>
                                    <Tooltip title={t('ankiDialog.resetSlider')}>
                                        <span>
                                            <IconButton
                                                edge="end"
                                                style={{ marginTop: -4 }}
                                                onClick={handleResetTimestampInterval}
                                            >
                                                <RestoreIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </Grid>
                                <Grid item>
                                    <Tooltip title={t('ankiDialog.zoomIn')}>
                                        <span>
                                            <IconButton
                                                edge="end"
                                                style={{ marginTop: -4 }}
                                                onClick={handleZoomInTimestampInterval}
                                            >
                                                <ZoomInIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </Grid>
                                <Grid item>
                                    <Tooltip title={t('ankiDialog.zoomOut')}>
                                        <span>
                                            <IconButton
                                                edge="end"
                                                style={{ marginTop: -4 }}
                                                onClick={handleZoomOutTimestampInterval}
                                            >
                                                <ZoomOutIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </Grid>
                                <Grid item>
                                    <Tooltip title={t('ankiDialog.applySelection')}>
                                        <span>
                                            <IconButton
                                                edge="end"
                                                style={{ marginTop: -4 }}
                                                disabled={
                                                    !timestampInterval ||
                                                    (lastAppliedTimestampIntervalToText !== undefined &&
                                                        timestampInterval[0] ===
                                                            lastAppliedTimestampIntervalToText[0] &&
                                                        timestampInterval[1] ===
                                                            lastAppliedTimestampIntervalToText[1]) ||
                                                    disableApplyTextSelection
                                                }
                                                onClick={handleApplyTimestampIntervalToText}
                                            >
                                                <DoneIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </Grid>
                            </Grid>
                        )}
                    </form>
                    {showQuickSelectFtue && lastSelectedExportMode !== undefined && (
                        <Alert
                            severity="info"
                            action={
                                <Button onClick={onDismissShowQuickSelectFtue} size="small">
                                    {t('action.ok')}
                                </Button>
                            }
                        >
                            {t('ankiDialog.quickSelectFtue', { shortcut: quickSelectShortcut })}
                        </Alert>
                    )}
                </DialogContent>
                <DialogActions>
                    <Tooltip title={t('cardSelectUi.title')}>
                        <AnkiDialogButton
                            ref={updateSpecificButtonRef}
                            disabled={disabled}
                            focusVisible={focusedAction === 'updateSpecific'}
                            onBlurVisible={handleActionBlur}
                            onClick={() => setCardSelectDialogOpen(true)}
                            component={(props) => (
                                <IconButton color="primary" size="small" {...props}>
                                    <SearchIcon />
                                </IconButton>
                            )}
                        />
                    </Tooltip>
                    <AnkiDialogButton
                        ref={openInAnkiButtonRef}
                        disabled={disabled}
                        focusVisible={focusedAction === 'gui'}
                        onBlurVisible={handleActionBlur}
                        onClick={handleOpenInAnki}
                    >
                        {t('ankiDialog.openInAnki')}
                    </AnkiDialogButton>
                    <AnkiDialogButton
                        ref={updateLastButtonRef}
                        disabled={disabled}
                        focusVisible={focusedAction === 'updateLast'}
                        onBlurVisible={handleActionBlur}
                        onClick={handleUpdateLastCard}
                    >
                        {t('ankiDialog.updateLastCard')}
                    </AnkiDialogButton>
                    <AnkiDialogButton
                        ref={exportButtonRef}
                        disabled={disabled}
                        focusVisible={focusedAction === 'default'}
                        onBlurVisible={handleActionBlur}
                        onClick={handleExport}
                    >
                        {t('ankiDialog.export')}
                    </AnkiDialogButton>
                </DialogActions>
            </MobileFullScreenDialog>
            <ImageDialog
                open={open && imageDialogOpen}
                image={image}
                interval={timestampBoundaryInterval}
                timestampInterval={imageTimestampInterval}
                onClose={handleCloseImageDialog}
                onTimestampChange={handleImageTimestampChange}
                onTimestampIntervalChange={handleImageTimestampIntervalChange}
            />
            <CardSelectView
                open={cardSelectDialogOpen}
                anki={anki}
                ankiSettings={settings}
                disabled={disabled}
                selectedNoteIds={selectedNoteIdsToUpdate ?? []}
                onSelect={setSelectedNoteIdsToUpdate}
                onUpdate={handleUpdateSelectedCards}
                onClose={() => setCardSelectDialogOpen(false)}
            />
        </>
    );
};

export default AnkiDialog;
