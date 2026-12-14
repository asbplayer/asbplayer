import { useCallback, useEffect, useState } from 'react';
import { asbError } from '@project/common/util/log';

const pictureInPicture = 'picture-in-picture';

interface PictureInPictureVideo extends HTMLVideoElement {
    readonly webkitPresentationMode?: 'inline' | 'fullscreen' | typeof pictureInPicture;
    webkitSupportsPresentationMode?(mode: typeof pictureInPicture): boolean;
    webkitSetPresentationMode?(mode: 'inline' | typeof pictureInPicture): void;
}

const events = [
    'loadedmetadata',
    'resize',
    'emptied',
    'enterpictureinpicture',
    'leavepictureinpicture',
    'webkitpresentationmodechanged',
];

export function isVideoInPictureInPicture(video: PictureInPictureVideo): boolean {
    return video.ownerDocument.pictureInPictureElement === video || video.webkitPresentationMode === pictureInPicture;
}

function supportedApi(video: PictureInPictureVideo) {
    const document = video.ownerDocument;
    if (!video.videoWidth || !video.videoHeight || video.disablePictureInPicture) return;
    if (document.pictureInPictureEnabled === false) return;

    // Some WebKit standalone windows expose the standard API but reject requests for the video.
    const webkitSupported = video.webkitSupportsPresentationMode?.(pictureInPicture);
    if (webkitSupported === false) return;
    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') return 'standard';
    if (webkitSupported && typeof video.webkitSetPresentationMode === 'function') return 'webkit';
}

export function usePictureInPicture(video: PictureInPictureVideo | undefined) {
    const [state, setState] = useState<{ video: PictureInPictureVideo; active: boolean; supported: boolean }>();

    useEffect(() => {
        if (!video) return;
        const update = () => {
            const active = isVideoInPictureInPicture(video);
            setState({ video, active, supported: active || supportedApi(video) !== undefined });
        };
        update();
        for (const event of events) video.addEventListener(event, update);
        return () => {
            for (const event of events) video.removeEventListener(event, update);
        };
    }, [video]);

    const toggle = useCallback(async () => {
        if (!video) return;
        try {
            const document = video.ownerDocument;
            if (document.pictureInPictureElement === video) {
                await document.exitPictureInPicture();
            } else if (video.webkitPresentationMode === pictureInPicture) {
                video.webkitSetPresentationMode?.('inline');
            } else {
                const api = supportedApi(video);
                if (api === 'standard') await video.requestPictureInPicture();
                else if (api === 'webkit') video.webkitSetPresentationMode?.(pictureInPicture);
            }
        } catch (error) {
            asbError('playback/pip', 'Picture-in-Picture request failed', error);
        }
    }, [video]);

    return state?.video === video && state?.supported ? { active: state.active, toggle } : undefined;
}
