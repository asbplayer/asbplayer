import useSnackbar from '@project/common/ui/hooks/use-snackbar';

/** Retain a timed-out resume offer until audio selection and subtitles are ready. */
export const useResumePlaybackSnackbar = ({
    position,
    audioReady,
    subtitlesReady,
    blocked,
    onDismiss,
}: {
    position: number | undefined;
    audioReady: boolean;
    subtitlesReady: boolean;
    blocked: boolean;
    onDismiss: () => void;
}) => {
    const ready = audioReady && subtitlesReady;
    const snackbar = useSnackbar({
        open: position !== undefined && !blocked,
        refreshKey: ready,
        onClose: onDismiss,
        onTimeout: () => {
            if (ready && !blocked) onDismiss();
        },
    });

    return blocked ? { ...snackbar, open: false } : snackbar;
};
