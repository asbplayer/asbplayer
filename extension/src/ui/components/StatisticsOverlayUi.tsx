import project from '@project/common/project';
import { ExtensionDictionaryStorage } from '@/services/extension-dictionary-storage';
import { ExtensionSettingsStorage } from '@/services/extension-settings-storage';
import type { ExtensionMessage } from '@project/common/app';
import { useChromeExtension } from '@project/common/app/ui/hooks/use-chrome-extension';
import { DictionaryProvider } from '@project/common/dictionary-db';
import type { AsbplayerSettings } from '@project/common/settings';
import { SettingsProvider } from '@project/common/settings';
import { asbError } from '@project/common/log';
import { createTheme } from '@project/common/ui/theme';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import CssBaseline from '@mui/material/CssBaseline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import StatisticsOverlay from '@project/common/ui/components/StatisticsOverlay';
import type {
    CloseStatisticsOverlayMessage,
    ElementExistsStatisticsOverlayMessage,
    Message,
    MoveStatisticsOverlayMessage,
    OpenStatisticsMessage,
    OpenStatisticsOverlayMessage,
    ResizeStatisticsOverlayMessage,
    StatisticsOverlayToTabCommand,
    TabToExtensionCommand,
} from '@project/common';
import Box from '@mui/material/Box';
import type { DictionaryStatisticsSentenceBucketEntry } from '@project/common/dictionary-statistics';
import { send, request } from '@project/extension/src/services/messaging';

export interface OpenStatisticsOverlayOneUncollectedDialogMessage extends Message {
    readonly command: 'open-statistics-overlay-one-uncollected-dialog';
    readonly entries: DictionaryStatisticsSentenceBucketEntry[];
    readonly totalSentences: number;
    readonly mediaId: string;
}

const dictionaryProvider = new DictionaryProvider(new ExtensionDictionaryStorage());
const settingsProvider = new SettingsProvider(new ExtensionSettingsStorage());

const StatisticsOverlayUi = () => {
    const [settings, setSettings] = useState<AsbplayerSettings>();
    const [mediaId, setMediaId] = useState<string>();
    const mediaIdRef = useRef<string | undefined>(undefined);
    const theme = useMemo(() => settings && createTheme(settings.themeType), [settings]);
    const extension = useChromeExtension({ component: 'statisticsPopup' });

    mediaIdRef.current = mediaId;

    useEffect(() => {
        void settingsProvider
            .getAll()
            .then(setSettings)
            .catch((error) => asbError('settings', 'Failed to load extension settings:', error));
    }, []);

    useEffect(() => {
        return extension.subscribe((message: ExtensionMessage) => {
            if (message.data.command === 'settings-updated') {
                void settingsProvider
                    .getAll()
                    .then(setSettings)
                    .catch((error) => asbError('settings', 'Failed to load extension settings:', error));
            }
        });
    }, [extension]);

    const handleOpenStatistics = useCallback(() => {
        const command: TabToExtensionCommand<OpenStatisticsMessage> = {
            sender: 'asbplayer-video-tab',
            message: {
                command: 'open-statistics',
            },
        };
        send(command);
    }, []);

    const overlayRef = useRef<HTMLDivElement | null>(null);
    const publishOverlaySize = useCallback(() => {
        if (!overlayRef.current) {
            return;
        }
        const command: StatisticsOverlayToTabCommand<ResizeStatisticsOverlayMessage> = {
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: {
                command: 'resize-statistics-overlay',
                width: overlayRef.current.getBoundingClientRect().width,
                height: overlayRef.current.getBoundingClientRect().height,
            },
        };
        send(command);
    }, []);
    const resizeObserver = useMemo(() => {
        return new ResizeObserver(() => publishOverlaySize());
    }, [publishOverlaySize]);

    useEffect(() => {
        if (mediaId !== undefined) {
            publishOverlaySize();
        }
    }, [mediaId, publishOverlaySize]);

    const handleOverlayRef = useCallback(
        (elm: HTMLDivElement | null) => {
            if (!elm) {
                return;
            }

            if (overlayRef.current) {
                resizeObserver.unobserve(overlayRef.current);
            }
            overlayRef.current = elm;
            publishOverlaySize();
            resizeObserver.observe(elm);
        },
        [publishOverlaySize, resizeObserver]
    );

    const handleReceivedSnapshot = useCallback(
        async (mediaId: string, trackIndex: number) => {
            if (settings === undefined) {
                return;
            }
            const videoElementExists = await request<
                boolean,
                StatisticsOverlayToTabCommand<ElementExistsStatisticsOverlayMessage>
            >({
                sender: 'asbplayer-statistics-overlay-to-tab',
                message: {
                    command: 'element-exists',
                    mediaId,
                },
            });

            if (!videoElementExists) {
                return;
            }
            setMediaId(mediaId);

            if (settings.dictionaryTracks[trackIndex].dictionaryAutoGenerateStatistics) {
                const command: StatisticsOverlayToTabCommand<OpenStatisticsOverlayMessage> = {
                    sender: 'asbplayer-statistics-overlay-to-tab',
                    message: {
                        command: 'open-statistics-overlay',
                        mediaId,
                        force: false,
                    },
                };
                send(command);
            }
        },
        [settings]
    );
    const handleCloseStatisticsOverlay = useCallback((targetMediaId?: string) => {
        const nextMediaId = targetMediaId ?? mediaIdRef.current;

        if (nextMediaId === undefined) {
            return;
        }
        const command: StatisticsOverlayToTabCommand<CloseStatisticsOverlayMessage> = {
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: {
                command: 'close-statistics-overlay',
                mediaId: nextMediaId,
            },
        };
        send(command);
    }, []);
    const handleStatisticsSnapshotCleared = useCallback(() => {
        handleCloseStatisticsOverlay(mediaIdRef.current);
        setMediaId(undefined);
    }, [handleCloseStatisticsOverlay]);
    const handleOpenSentenceDetails = useCallback(
        (entries: DictionaryStatisticsSentenceBucketEntry[], totalSentences: number) => {
            if (!mediaId) {
                return;
            }
            const command: StatisticsOverlayToTabCommand<OpenStatisticsOverlayOneUncollectedDialogMessage> = {
                sender: 'asbplayer-statistics-overlay-to-tab',
                message: {
                    command: 'open-statistics-overlay-one-uncollected-dialog',
                    mediaId,
                    entries,
                    totalSentences,
                },
            };
            send(command);
        },
        [mediaId]
    );
    const handleMoveOverlayBy = useCallback((deltaX: number, deltaY: number) => {
        const command: StatisticsOverlayToTabCommand<MoveStatisticsOverlayMessage> = {
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: {
                command: 'move-statistics-overlay',
                deltaX,
                deltaY,
            },
        };
        send(command);
    }, []);

    const { initialized: i18nInitialized } = useI18n({ language: settings?.language ?? project.defaultLanguage });

    if (!settings || theme === undefined || !i18nInitialized) {
        return null;
    }

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box
                sx={{
                    display: 'flex',
                    justifyContent: 'center',
                    width: '100%',
                }}
            >
                <StatisticsOverlay
                    ref={handleOverlayRef}
                    open
                    dictionaryProvider={dictionaryProvider}
                    onOpenStatistics={handleOpenStatistics}
                    onReceivedSnapshot={handleReceivedSnapshot}
                    onSnapshotCleared={handleStatisticsSnapshotCleared}
                    onClose={handleCloseStatisticsOverlay}
                    onMoveBy={handleMoveOverlayBy}
                    onOpenSentenceDetails={handleOpenSentenceDetails}
                />
            </Box>
        </ThemeProvider>
    );
};

export default StatisticsOverlayUi;
