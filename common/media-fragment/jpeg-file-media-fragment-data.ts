import { resizeCanvas, trimBlackBarsFromCanvas } from '@project/common/image-processing/image-transformer';
import {
    CancelledMediaFragmentDataRenderingError,
    createVideoElement,
    disposeVideoElement,
    makeMediaFragmentFileName,
    mediaFragmentErrorForFile,
    usesFfmpegVideo,
} from '@project/common/media-fragment/media-fragment-base';
import type { MediaFragmentData } from '@project/common/media-fragment/media-fragment-base';
import type { FileModel, MediaFragmentErrorCode } from '@project/common/model';
import { getFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';

export const defaultJpegCompressionQuality = 0.85;

const resolveJpegCompressionQuality = (quality: number) => {
    if (!Number.isFinite(quality)) {
        return defaultJpegCompressionQuality;
    }

    return Math.max(0, Math.min(1, quality));
};

export class JpegFileMediaFragmentData implements MediaFragmentData {
    private readonly _file: FileModel;
    private readonly _timestamp: number;
    private readonly _maxWidth: number;
    private readonly _maxHeight: number;
    private readonly _trimBlackBars: boolean;
    private readonly _name: string;
    private readonly _jpegCompressionQuality: number;
    private _video?: HTMLVideoElement;
    private _canvas?: HTMLCanvasElement;
    private _canvasPromise?: Promise<HTMLCanvasElement>;
    private _canvasPromiseReject?: (error: Error) => void;

    constructor(
        file: FileModel,
        timestamp: number,
        maxWidth: number,
        maxHeight: number,
        trimBlackBars: boolean,
        jpegCompressionQuality: number = defaultJpegCompressionQuality,
        video?: HTMLVideoElement,
        canvas?: HTMLCanvasElement
    ) {
        this._file = file;
        this._name = `${makeMediaFragmentFileName(file.name, timestamp)}.jpeg`;
        this._timestamp = timestamp;
        this._maxWidth = maxWidth;
        this._maxHeight = maxHeight;
        this._trimBlackBars = trimBlackBars;
        this._jpegCompressionQuality = resolveJpegCompressionQuality(jpegCompressionQuality);
        this._video = video;
        this._canvas = canvas;
    }

    get name() {
        return this._name;
    }

    get timestamp() {
        return this._timestamp;
    }

    get extension() {
        return 'jpeg';
    }

    get animated() {
        return false;
    }

    get error(): MediaFragmentErrorCode | undefined {
        return mediaFragmentErrorForFile(this._file);
    }

    atTimestamp(timestamp: number) {
        if (timestamp === this._timestamp) {
            return this;
        }

        const canvasPromiseReject = this._canvasPromiseReject;
        if (canvasPromiseReject) {
            this._canvasPromise = undefined;
            this._canvasPromiseReject = undefined;
            canvasPromiseReject(new CancelledMediaFragmentDataRenderingError());
        }

        return new JpegFileMediaFragmentData(
            this._file,
            timestamp,
            this._maxWidth,
            this._maxHeight,
            this._trimBlackBars,
            this._jpegCompressionQuality,
            this._video,
            this._canvas
        );
    }

    get canChangeTimestamp() {
        return true;
    }

    async base64(): Promise<string> {
        const canvas = await this._getCanvas();
        const dataUrl = canvas.toDataURL('image/jpeg', this._jpegCompressionQuality);
        return dataUrl.substring(dataUrl.indexOf(',') + 1);
    }

    async blob(): Promise<Blob> {
        const canvas = await this._getCanvas();
        return new Promise((resolve, reject) => {
            canvas.toBlob(
                (blob) => {
                    if (blob === null) {
                        reject(new Error('Could not obtain blob'));
                    } else {
                        resolve(blob);
                    }
                },
                'image/jpeg',
                this._jpegCompressionQuality
            );
        });
    }

    async dataUrl() {
        const canvas = await this._getCanvas();
        return canvas.toDataURL('image/jpeg', this._jpegCompressionQuality);
    }

    private async _getCanvas(): Promise<HTMLCanvasElement> {
        if (this._canvasPromise) {
            return this._canvasPromise;
        }

        const canvasPromise: Promise<HTMLCanvasElement> = this._renderCanvas().catch((error) => {
            if (this._canvasPromise === canvasPromise) {
                this._canvasPromise = undefined;
            }

            this._canvasPromiseReject = undefined;
            throw error;
        });
        this._canvasPromise = canvasPromise;
        return canvasPromise;
    }

    private async _renderCanvas(): Promise<HTMLCanvasElement> {
        if (usesFfmpegVideo(this._file)) {
            return this._renderRemuxedCanvas(this._file.id, this._file.ffmpegVideoTrackIndex);
        }
        const video = await this._videoElement(this._file);
        return this._seekAndDrawVideo(video, this._timestamp / 1000);
    }

    private async _renderRemuxedCanvas(sourceId: string, trackIndex: number): Promise<HTMLCanvasElement> {
        const source = getFfmpegMediaSource(sourceId);
        if (!source) throw new Error('The source file is no longer available for video screenshots');

        const targetMs = Math.max(0, this._timestamp);
        const controller = new AbortController();
        const cancellationError = () =>
            controller.signal.reason instanceof Error
                ? controller.signal.reason
                : new CancelledMediaFragmentDataRenderingError();
        this._canvasPromiseReject = (error) => controller.abort(error);

        let blob: Blob;
        let startMs: number;
        try {
            ({ blob, startMs } = await source.remuxVideoGop({
                file: source.file,
                trackIndex,
                targetMs,
                signal: controller.signal,
            }));
        } catch (error) {
            if (controller.signal.aborted) throw cancellationError();
            throw error;
        }
        if (controller.signal.aborted) throw cancellationError();

        const blobUrl = URL.createObjectURL(blob);
        let tempVideo: HTMLVideoElement | undefined;
        try {
            const videoPromise = createVideoElement(blobUrl);
            tempVideo = await new Promise<HTMLVideoElement>((resolve, reject) => {
                const abort = () => reject(cancellationError());
                controller.signal.addEventListener('abort', abort, { once: true });
                void videoPromise.then(
                    (video) => {
                        controller.signal.removeEventListener('abort', abort);
                        if (controller.signal.aborted) {
                            disposeVideoElement(video);
                            abort();
                            return;
                        }
                        resolve(video);
                    },
                    (error) => {
                        controller.signal.removeEventListener('abort', abort);
                        reject(controller.signal.aborted ? cancellationError() : error);
                    }
                );
            });
            if (controller.signal.aborted) throw cancellationError();
            return await this._seekAndDrawVideo(tempVideo, Math.max(0, targetMs - startMs) / 1000);
        } finally {
            disposeVideoElement(tempVideo);
            URL.revokeObjectURL(blobUrl);
        }
    }

    private _seekAndDrawVideo(video: HTMLVideoElement, targetSeconds: number): Promise<HTMLCanvasElement> {
        const calculateCurrentTime = () => Math.max(0, Math.min(video.duration, targetSeconds));

        return new Promise((resolve, reject) => {
            let settled = false;

            const cleanup = () => {
                video.removeEventListener('loadedmetadata', onLoadedMetadata);
                video.removeEventListener('seeked', onSeeked);
                video.removeEventListener('error', onVideoError);
            };

            const fail = (error: unknown) => {
                if (settled) {
                    return;
                }

                settled = true;
                cleanup();
                this._canvasPromiseReject = undefined;
                reject(error instanceof Error ? error : new Error(String(error)));
            };

            const finish = () => {
                this._drawCanvas(video)
                    .then((canvas) => {
                        if (settled) {
                            return;
                        }

                        settled = true;
                        cleanup();
                        this._canvasPromiseReject = undefined;
                        resolve(canvas);
                    })
                    .catch(fail);
            };

            const onSeeked = () => {
                finish();
            };

            const onVideoError = () => {
                fail(new Error(video.error?.message ?? 'Could not load video to obtain screenshot'));
            };

            const onLoadedMetadata = () => {
                video.currentTime = calculateCurrentTime();
            };

            this._canvasPromiseReject = (error) => {
                fail(error);
            };

            video.addEventListener('seeked', onSeeked, { once: true });
            video.addEventListener('error', onVideoError, { once: true });

            if (Number.isFinite(video.duration)) {
                video.currentTime = calculateCurrentTime();
            } else {
                video.addEventListener('loadedmetadata', onLoadedMetadata, { once: true });
            }
        });
    }

    private async _drawCanvas(video: HTMLVideoElement): Promise<HTMLCanvasElement> {
        if (!this._canvas) {
            this._canvas = document.createElement('canvas');
        }

        const canvas = this._canvas;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        ctx!.drawImage(video, 0, 0, canvas.width, canvas.height);

        if (this._trimBlackBars) {
            trimBlackBarsFromCanvas(canvas, ctx!);
        }

        if (this._maxWidth > 0 || this._maxHeight > 0) {
            await resizeCanvas(canvas, ctx!, this._maxWidth, this._maxHeight);
        }

        return canvas;
    }

    private async _videoElement(file: FileModel): Promise<HTMLVideoElement> {
        if (!this._video) {
            this._video = await createVideoElement(file.blobUrl);
        }

        return this._video;
    }

    dispose() {
        const canvasPromiseReject = this._canvasPromiseReject;
        if (canvasPromiseReject) {
            this._canvasPromise = undefined;
            this._canvasPromiseReject = undefined;
            canvasPromiseReject(new CancelledMediaFragmentDataRenderingError());
        }
        disposeVideoElement(this._video);
        this._video = undefined;
        this._canvas?.remove();
    }
}
