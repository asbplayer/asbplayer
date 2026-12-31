import { asbError } from '@project/common/log';
import { encodeClipboardPng } from '@project/common/util/clipboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
    MediaFragmentModel,
    AudioModel,
    SubtitleModel,
    AnkiUiState,
    AnkiUiInitialState,
    AnkiUiResumeState,
    AnkiUiSavedState,
    AnkiUiBridgeRerecordMessage,
    AnkiUiBridgeResumeMessage,
    AnkiUiBridgeRewindMessage,
    ClipboardWriteForegroundMessage,
    Message,
    UpdateStateMessage,
    FileModel,
    EncodeMp3Message,
    AnkiDialogSettingsMessage,
    ActiveProfileMessage,
    AnkiDialogSettings,
    AnkiUiBridgeExportedMessage,
    AnkiDialogDismissedQuickSelectFtueMessage,
} from '@project/common';
import { createTheme } from '@project/common/ui/theme';
import type { Profile } from '@project/common/settings';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import type { AlertColor } from '@mui/material/Alert';
import Alert from '@mui/material/Alert';
import CssBaseline from '@mui/material/CssBaseline';
import AnkiDialog from '@project/common/ui/components/AnkiDialog';
import Snackbar from '@mui/material/Snackbar';
import type Bridge from '@project/extension/src/ui/bridge';
import type { PaletteMode } from '@mui/material/styles';
import type { AnkiDialogState } from '@project/common/ui/components/AnkiDialog';
import { CustomFieldRenderSession, formatFieldDiagnostics } from '@project/common/custom-field-template';
import { LocalizedError } from '@project/common/util/localized-error';
import { BridgeFetcher } from '@project/extension/src/ui/bridge-fetcher';
import type { ExportParams } from '@project/common/integrations/anki';
import { Anki } from '@project/common/integrations/anki';
import { v4 as uuidv4 } from 'uuid';
import { base64ToBlob, blobToBase64 } from '@project/common/util/base64';
import { isMobile } from '@project/common/environment';
import { StyledEngineProvider } from '@mui/material/styles';
import LogoIcon from '@project/common/ui/components/LogoIcon';

interface Props {
    bridge: Bridge;
}

export default function AnkiUi({ bridge }: Props) {
    const { t } = useTranslation();
    const [open, setOpen] = useState<boolean>(false);
    const [disabled, setDisabled] = useState<boolean>(false);
    const [canRerecord, setCanRerecord] = useState<boolean>(false);
    const [subtitle, setSubtitle] = useState<SubtitleModel>();
    const [surroundingSubtitles, setSurroundingSubtitles] = useState<SubtitleModel[]>();
    const [text, setText] = useState<string>();
    const [serializedAudio, setSerializedAudio] = useState<AudioModel>();
    const [serializedImage, setSerializedImage] = useState<MediaFragmentModel>();
    const [file, setFile] = useState<FileModel>();
    const [source, setSource] = useState<string>('');
    const [url, setUrl] = useState<string>('');
    const [definition, setDefinition] = useState('');
    const [word, setWord] = useState('');
    const [customFieldValues, setCustomFieldValues] = useState<{ [key: string]: string }>({});
    const [customFieldOverrides, setCustomFieldOverrides] = useState<{ [key: string]: string }>({});
    const [initialTimestampInterval, setInitialTimestampInterval] = useState<number[]>();
    const [timestampInterval, setTimestampInterval] = useState<number[]>();
    const [timestampBoundaryInterval, setTimestampBoundaryInterval] = useState<number[]>();
    const [lastAppliedTimestampIntervalToText, setLastAppliedTimestampIntervalToText] = useState<number[]>();
    const [lastAppliedTimestampIntervalToAudio, setLastAppliedTimestampIntervalToAudio] = useState<number[]>();
    const [settings, setSettings] = useState<AnkiDialogSettings>();
    const [alertSeverity, setAlertSeverity] = useState<AlertColor>('error');
    const [alertOpen, setAlertOpen] = useState<boolean>(false);
    const [alert, setAlert] = useState<string>('');
    const [dialogRequestedTimestamp, setDialogRequestedTimestamp] = useState<number>(0);
    const [profiles, setProfiles] = useState<Profile[]>();
    const [activeProfile, setActiveProfile] = useState<string>();
    const [ftueHasSeenAnkiDialogQuickSelect, setFtueHasSeenAnkiDialogQuickSelect] = useState<boolean>();
    const [inTutorial, setInTutorial] = useState<boolean>(false);
    const [customFieldSession, setCustomFieldSession] = useState<CustomFieldRenderSession>();

    const theme = useMemo(() => createTheme((settings?.themeType ?? 'dark') as PaletteMode), [settings?.themeType]);
    const anki = useMemo(
        () => (settings ? new Anki(settings, new BridgeFetcher(bridge)) : undefined),
        [settings, bridge]
    );
    const dialogStateRef = useRef<AnkiDialogState>(undefined);
    const openCardSelectDialogActionRef = useRef<() => void>(undefined);
    const [initialCardSelectDialogOpen, setInitialCardSelectDialogOpen] = useState<boolean>(false);

    const savedState = useCallback(() => {
        const dialogState = dialogStateRef.current!;
        const savedState: AnkiUiSavedState = {
            subtitle: subtitle!,
            text: dialogState.text,
            surroundingSubtitles: dialogState.surroundingSubtitles,
            definition: dialogState.definition,
            image: serializedImage,
            audio: serializedAudio,
            file,
            word: dialogState.word,
            source: dialogState.source,
            url: dialogState.url,
            customFieldValues: dialogState.customFieldValues,
            customFieldOverrides: dialogState.customFieldOverrides,
            initialTimestampInterval: dialogState.initialTimestampInterval!,
            timestampInterval: dialogState.timestampInterval!,
            timestampBoundaryInterval: dialogState.timestampBoundaryInterval,
            lastAppliedTimestampIntervalToText: dialogState.lastAppliedTimestampIntervalToText!,
            lastAppliedTimestampIntervalToAudio: dialogState.lastAppliedTimestampIntervalToAudio,
            dialogRequestedTimestamp: dialogRequestedTimestamp,
        };
        return savedState;
    }, [subtitle, serializedImage, serializedAudio, file, dialogRequestedTimestamp]);

    useEffect(() => {
        return bridge.addClientMessageListener((message: Message) => {
            if (message.command !== 'updateState') {
                return;
            }

            const s = (message as UpdateStateMessage).state as AnkiUiState;

            if (s.type === 'initial') {
                setCustomFieldSession(
                    new CustomFieldRenderSession({
                        deferEffectful: (s as AnkiUiInitialState).origin === 'history',
                    })
                );
                setTimestampInterval((s.audio?.start && s.audio?.end && [s.audio.start, s.audio.end]) || undefined);
                setTimestampBoundaryInterval(undefined);
                setInitialTimestampInterval(undefined);
                setLastAppliedTimestampIntervalToText(undefined);
                setLastAppliedTimestampIntervalToAudio(undefined);
                if ((s as AnkiUiInitialState).cardSelectOpen) {
                    openCardSelectDialogActionRef.current?.();
                    setInitialCardSelectDialogOpen(true);
                }
            } else if (s.type === 'resume') {
                setCustomFieldSession((previous) => previous ?? new CustomFieldRenderSession());
                const state = s as AnkiUiResumeState;
                setInitialTimestampInterval(state.initialTimestampInterval);
                setTimestampInterval(state.timestampInterval);
                setTimestampBoundaryInterval(state.timestampBoundaryInterval);
                setLastAppliedTimestampIntervalToText(state.lastAppliedTimestampIntervalToText);
                setLastAppliedTimestampIntervalToAudio(state.lastAppliedTimestampIntervalToAudio);
            }

            setText(s.text);
            setDefinition(s.definition ?? '');
            setWord(s.word ?? '');
            setCustomFieldValues(s.customFieldValues ?? {});
            setCustomFieldOverrides(s.customFieldOverrides ?? {});
            setCanRerecord(s.canRerecord);
            setSubtitle(s.subtitle);
            setSurroundingSubtitles(s.surroundingSubtitles);
            setSource(s.source);
            setUrl(s.url ?? '');
            setDialogRequestedTimestamp(s.dialogRequestedTimestamp);
            setSerializedAudio(s.audio);
            setSerializedImage(s.image);
            setFile(s.file);
            setDisabled(false);
            setSettings(s.settings);
            setActiveProfile(s.activeProfile);
            setProfiles(s.profiles);
            setOpen(s.open);
            setFtueHasSeenAnkiDialogQuickSelect(s.ftueHasSeenAnkiDialogQuickSelect);
            setInTutorial(s.inTutorial);
        });
    }, [bridge]);

    useEffect(() => bridge.serverIsReady(), [bridge]);

    useEffect(() => {
        return () => customFieldSession?.dispose();
    }, [customFieldSession]);

    const handleProceed = useCallback(
        async (params: ExportParams) => {
            setDisabled(true);

            try {
                const { result, diagnostics } = await anki!.export(params);

                const message: AnkiUiBridgeExportedMessage = {
                    command: 'exported',
                    mode: params.mode,
                    result:
                        params.mode === 'gui' || result === undefined || result === null ? undefined : String(result),
                    diagnostics: params.mode === 'gui' || diagnostics.length === 0 ? undefined : diagnostics,
                };
                bridge.sendMessageFromServer(message);

                if (params.mode === 'gui') {
                    const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning');
                    if (warnings.length > 0) {
                        setAlertSeverity('warning');
                        setAlert(formatFieldDiagnostics(warnings, t));
                        setAlertOpen(true);
                    }
                } else {
                    setOpen(false);
                    const resumeMessage: AnkiUiBridgeResumeMessage = {
                        command: 'resume',
                        uiState: savedState(),
                        cardExported: true,
                    };
                    bridge.sendMessageFromServer(resumeMessage);
                }

                if (params.mode === 'updateLast' || params.mode === 'updateSpecific') {
                    bridge.sendMessageFromServer({ command: 'card-updated-dialog' });
                } else if (params.mode === 'default') {
                    bridge.sendMessageFromServer({ command: 'card-exported-dialog' });
                }
            } catch (e) {
                asbError('anki/ui', e);
                setAlertSeverity('error');

                if (e instanceof LocalizedError) {
                    setAlert(e.localize(t) ?? '<failed to localize error>');
                } else if (e instanceof Error) {
                    setAlert(e.message);
                } else {
                    setAlert(String(e));
                }

                setAlertOpen(true);
            } finally {
                setDisabled(false);
            }
        },
        [anki, bridge, savedState, t]
    );

    const handleCancel = useCallback(() => {
        setOpen(false);
        const message: AnkiUiBridgeResumeMessage = { command: 'resume', uiState: savedState(), cardExported: false };
        bridge.sendMessageFromServer(message);
    }, [bridge, savedState]);

    const handleRewind = useCallback(() => {
        setOpen(false);
        const message: AnkiUiBridgeRewindMessage = { command: 'rewind', uiState: savedState() };
        bridge.sendMessageFromServer(message);
    }, [bridge, savedState]);

    const handleRerecord = useCallback(() => {
        setOpen(false);

        const state = savedState();
        const message: AnkiUiBridgeRerecordMessage = {
            command: 'rerecord',
            uiState: state,
            recordStart: state.timestampInterval[0],
            recordEnd: state.timestampInterval[1],
        };

        bridge.sendMessageFromServer(message);
    }, [bridge, savedState]);

    const handleOpenSettings = useCallback(() => {
        bridge.sendMessageFromServer({ command: 'openSettings' });
    }, [bridge]);

    const handleSetActiveProfile = useCallback(
        (profile: string | undefined) => {
            const message: ActiveProfileMessage = { command: 'activeProfile', profile: profile };
            bridge.sendMessageFromServer(message);
        },
        [bridge]
    );

    const handleDismissShowQuickSelectFtue = useCallback(() => {
        setFtueHasSeenAnkiDialogQuickSelect(true);
        const message: AnkiDialogDismissedQuickSelectFtueMessage = {
            command: 'dismissedQuickSelectFtue',
        };
        bridge.sendMessageFromServer(message);
    }, [bridge]);

    const lastFocusOutRef = useRef<HTMLElement>(undefined);

    const handleFocusOut = useCallback((event: FocusEvent) => {
        if (event.target instanceof HTMLElement) {
            lastFocusOutRef.current = event.target;
        }
    }, []);

    const handleCopyImageToClipboard = useCallback(
        async (blob: Blob) => {
            try {
                const message: ClipboardWriteForegroundMessage = {
                    command: 'clipboard-write-foreground',
                    data: await encodeClipboardPng(blob),
                };
                bridge.sendMessageFromServer(message);
            } catch (error) {
                asbError('anki/ui', 'Could not copy image', error);
            }
        },
        [bridge]
    );

    useEffect(() => {
        return bridge.addClientMessageListener((message) => {
            if (message.command === 'focus') {
                lastFocusOutRef.current?.focus();
            } else if (message.command === 'settings') {
                const settingsMessage = message as AnkiDialogSettingsMessage;
                setSettings(settingsMessage.settings);
                setProfiles(settingsMessage.profiles);
                setActiveProfile(settingsMessage.activeProfile);
            } else if (message.command === 'rewind') {
                handleRewind();
            }
        });
    }, [bridge, handleRewind]);

    useEffect(() => {
        if (open) {
            window.removeEventListener('focusout', handleFocusOut);
            window.addEventListener('focusout', handleFocusOut);
        } else {
            window.removeEventListener('focusout', handleFocusOut);
        }
    }, [open, handleFocusOut]);

    const card = useMemo(() => {
        if (!subtitle || !surroundingSubtitles) {
            return undefined;
        }

        return {
            subtitle,
            surroundingSubtitles,
            url,
            audio: serializedAudio,
            image: serializedImage,
            file,
            subtitleFileName: source,
            mediaTimestamp: serializedAudio?.start ?? subtitle.start,
            text,
            word,
            definition,
            customFieldValues,
            customFieldOverrides,
        };
    }, [
        file,
        source,
        subtitle,
        surroundingSubtitles,
        url,
        serializedImage,
        serializedAudio,
        text,
        word,
        definition,
        customFieldValues,
        customFieldOverrides,
    ]);

    const mp3Encoder = useCallback(
        async (blob: Blob, extension: string) => {
            const encodeMp3Message: EncodeMp3Message = {
                command: 'encode-mp3',
                base64: await blobToBase64(blob),
                extension,
                messageId: uuidv4(),
            };
            const { base64 } = await bridge.sendMessageFromServerAndExpectResponse(encodeMp3Message, 60_000);
            return base64ToBlob(base64, 'audio/mp3');
        },
        [bridge]
    );

    const showAnkiDialogQuickSelectFtue = !isMobile && ftueHasSeenAnkiDialogQuickSelect === false;

    return (
        <StyledEngineProvider injectFirst>
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <Snackbar
                    anchorOrigin={{ horizontal: 'center', vertical: 'top' }}
                    open={alertOpen}
                    autoHideDuration={5000}
                    onClose={() => setAlertOpen(false)}
                >
                    <Alert
                        onClose={() => setAlertOpen(false)}
                        severity={alertSeverity}
                        icon={<LogoIcon fontSize="small" />}
                        sx={{ '& .MuiAlert-message': { whiteSpace: 'pre-line' } }}
                    >
                        {alert}
                    </Alert>
                </Snackbar>
                {settings && card && anki && customFieldSession && (
                    <AnkiDialog
                        open={open}
                        disabled={disabled}
                        card={card}
                        customFieldSession={customFieldSession}
                        settings={settings}
                        profiles={profiles}
                        activeProfile={activeProfile}
                        onSetActiveProfile={handleSetActiveProfile}
                        anki={anki}
                        onProceed={handleProceed}
                        onRerecord={canRerecord ? handleRerecord : undefined}
                        onCancel={handleCancel}
                        onOpenSettings={handleOpenSettings}
                        onCopyImageToClipboard={handleCopyImageToClipboard}
                        source={source}
                        initialTimestampInterval={initialTimestampInterval}
                        timestampBoundaryInterval={timestampBoundaryInterval}
                        timestampInterval={timestampInterval}
                        lastAppliedTimestampIntervalToText={lastAppliedTimestampIntervalToText}
                        lastAppliedTimestampIntervalToAudio={lastAppliedTimestampIntervalToAudio}
                        showQuickSelectFtue={showAnkiDialogQuickSelectFtue}
                        onDismissShowQuickSelectFtue={handleDismissShowQuickSelectFtue}
                        stateRef={dialogStateRef}
                        openCardSelectDialogActionRef={openCardSelectDialogActionRef}
                        initialCardSelectDialogOpen={initialCardSelectDialogOpen}
                        mp3Encoder={mp3Encoder}
                        lastSelectedExportMode={settings.lastSelectedAnkiExportMode}
                        inTutorial={inTutorial}
                    />
                )}
            </ThemeProvider>
        </StyledEngineProvider>
    );
}
