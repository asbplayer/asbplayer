import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ImageCaptureParams } from '@project/common';
import { OffscreenAudioRecorder } from '@project/extension/src/services/audio-recorder-delegate';
import type { SettingsProvider } from '@project/common/settings';
import { StartRecordingErrorCode } from '@project/common';

vi.mock('@project/extension/src/services/build-flags', () => ({ isFirefoxBuild: false }));
vi.mock('@project/extension/src/services/animated-webp-media', () => ({
    animatedWebpSettings: vi.fn(async () => ({ fps: 10, quality: 0.85 })),
}));
vi.mock('@project/extension/src/services/video-capturer', () => ({
    resolveCaptureArea: vi.fn(async () => ({
        rect: { left: 10, top: 20, width: 100, height: 100 },
        viewport: { width: 1000, height: 500, devicePixelRatio: 2 },
    })),
}));
vi.mock('@project/extension/src/services/offscreen-document', () => ({
    ensureOffscreenAudioServiceDocument: vi.fn(async () => undefined),
}));

const requester = { tabId: 1, src: 'blob:video' };
const captureParams: ImageCaptureParams = {
    maxWidth: 0,
    maxHeight: 0,
    rect: { left: 0, top: 0, width: 100, height: 100 },
    trimBlackBars: false,
};
const image = { captureParams, armed: false };

const mp3 = { encodeAsMp3: true, normalizeAudio: true };
const unencoded = { encodeAsMp3: false, normalizeAudio: false };

describe('OffscreenAudioRecorder', () => {
    let sendMessage: Mock<(command: any) => Promise<unknown>>;
    let recorder: OffscreenAudioRecorder;
    const animatedWebp = {
        rect: { left: 10, top: 20, width: 100, height: 100 },
        viewport: { width: 1000, height: 500, devicePixelRatio: 2 },
        maxWidth: 0,
        maxHeight: 0,
        fps: 10,
        quality: 0.85,
    };
    const sentMessages = () => sendMessage.mock.calls.map(([command]) => command.message);

    beforeEach(() => {
        sendMessage = vi.fn(async () => ({ started: true }));
        (globalThis as any).browser = {
            runtime: { sendMessage },
            tabCapture: { getMediaStreamId: (_: unknown, callback: (id: string) => void) => callback('stream') },
        };
        recorder = new OffscreenAudioRecorder({} as SettingsProvider);
    });

    afterEach(() => {
        delete (globalThis as any).browser;
    });

    it('records audio only with a new stream when no image is requested', async () => {
        await recorder.startWithTimeout(1000, mp3, 'id', requester);

        expect(sentMessages()).toEqual([
            {
                command: 'start-recording-audio-with-timeout',
                timeout: 1000,
                encodeAsMp3: true,
                normalizeAudio: true,
                streamId: 'stream',
                requestId: 'id',
                image: undefined,
            },
        ]);
    });

    it('asks for an animated WebP of the resolved capture area', async () => {
        await recorder.start('id', requester, image);

        expect(sentMessages()).toEqual([
            { command: 'start-recording-audio', streamId: 'stream', requestId: 'id', image: animatedWebp },
        ]);
    });

    it('uses the armed capture instead of a new stream', async () => {
        await recorder.startWithTimeout(1000, unencoded, 'id', requester, { captureParams, armed: true });

        expect(sentMessages()).toHaveLength(1);
        expect(sentMessages()[0]).toMatchObject({ streamId: undefined, image: animatedWebp });
    });

    it('asks again with a new stream when the armed capture is gone', async () => {
        sendMessage.mockResolvedValueOnce({ started: false, armedCaptureMissing: true });

        await expect(
            recorder.startWithTimeout(1000, unencoded, 'id', requester, { captureParams, armed: true })
        ).resolves.toEqual({ started: true });
        expect(sentMessages().map((message) => message.streamId)).toEqual([undefined, 'stream']);
    });

    it.each([
        {
            name: 'missing activeTab permission',
            message: 'Extension has not been invoked for the current page (see activeTab permission).',
            expectedCode: StartRecordingErrorCode.noActiveTabPermission,
        },
        {
            name: 'another capture error',
            message: 'Capture failed',
            expectedCode: StartRecordingErrorCode.other,
        },
    ])('reports $name without starting WebP recording', async ({ message, expectedCode }) => {
        const browserMock = (globalThis as any).browser;

        browserMock.tabCapture.getMediaStreamId = (_: unknown, callback: (id: string | undefined) => void) => {
            browserMock.runtime.lastError = { message };

            try {
                callback(undefined);
            } finally {
                delete browserMock.runtime.lastError;
            }
        };

        const response = await recorder.startWithTimeout(1000, unencoded, 'id', requester, image);

        expect(response).toEqual({
            started: false,
            error: {
                code: expectedCode,
                message,
            },
        });
        expect(sendMessage).not.toHaveBeenCalled();
    });
});
