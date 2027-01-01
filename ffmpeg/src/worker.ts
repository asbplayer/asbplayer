import { NativeBridge } from '@project/ffmpeg/native';
import type { NativeModule } from '@project/ffmpeg/native';
import { createInputReader } from '@project/ffmpeg/input-reader';
import type { InputReader } from '@project/ffmpeg/input-reader';
import type { FfmpegDiagnostics, WorkerReply, WorkerReplyBody, WorkerRequest } from '@project/ffmpeg/protocol';

// The package also compiles its main-thread API with DOM types, without WebWorker globals.
declare const FileReaderSync: { new (): { readAsArrayBuffer(blob: Blob): ArrayBuffer } };

type WorkerScope = {
    postMessage(message: WorkerReply, transfer?: Transferable[]): void;
    onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

const uint32Max = 0xffffffff;
const isUint32 = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= uint32Max;

const scope = self as unknown as WorkerScope;
let bridge: NativeBridge | undefined;
let sessionId: string | undefined;
let fileReader: { readAsArrayBuffer(blob: Blob): ArrayBuffer } | undefined;
const audioStreamReadersByHandle = new Map<number, InputReader>();
const videoRemuxReadersByHandle = new Map<number, InputReader>();

const openReader = (input: Blob): InputReader => {
    fileReader ??= new FileReaderSync();
    const reader = fileReader;
    return createInputReader(input, (slice) => reader.readAsArrayBuffer(slice));
};

const reply = (request: WorkerRequest, value: WorkerReplyBody, transfer?: Transferable[]) =>
    scope.postMessage({ sessionId: request.sessionId, requestId: request.requestId, ...value }, transfer);

const handleInitialize = async (request: Extract<WorkerRequest, { operation: 'initialize' }>) => {
    if (bridge !== undefined || sessionId !== undefined) throw new Error('The worker is already initialized');
    sessionId = request.sessionId;
    const imported = (await import(request.coreURL)) as {
        default: (options: { locateFile: (path: string) => string }) => Promise<NativeModule>;
    };
    const module = await imported.default({
        locateFile: (path) => (path.endsWith('.wasm') ? request.wasmURL : new URL(path, request.coreURL).href),
    });
    bridge = NativeBridge.create(module);
    return bridge.inspect();
};

const handleOpenAudioStream = (
    request: Extract<WorkerRequest, { operation: 'openAudioStream' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    if (!(request.input instanceof Blob) || !isUint32(request.trackIndex)) {
        throw new Error('Invalid FFmpeg audio stream request');
    }
    const reader = openReader(request.input);
    const info = bridge.openAudioStream(
        reader,
        request.trackIndex,
        (chunk) => reply(request, { type: 'chunk', chunk }, [chunk]),
        onDiagnostics
    );
    audioStreamReadersByHandle.set(info.handle, reader);
    return info;
};

const handleReadAudioStream = (
    request: Extract<WorkerRequest, { operation: 'readAudioStream' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    const reader = audioStreamReadersByHandle.get(request.handle);
    if (!reader) throw new Error('Unknown FFmpeg audio stream handle');
    return bridge.readAudioStream(
        request.handle,
        reader,
        (chunk) => reply(request, { type: 'chunk', chunk }, [chunk]),
        onDiagnostics
    );
};

const handleSeekAudioStream = (
    request: Extract<WorkerRequest, { operation: 'seekAudioStream' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    const reader = audioStreamReadersByHandle.get(request.handle);
    if (!reader) throw new Error('Unknown FFmpeg audio stream handle');
    if (!Number.isFinite(request.targetSeconds) || request.targetSeconds < 0) {
        throw new Error('Invalid FFmpeg audio seek request');
    }
    bridge.seekAudioStream(request.handle, reader, request.targetSeconds, onDiagnostics);
    return null;
};

const handleCloseAudioStream = (
    request: Extract<WorkerRequest, { operation: 'closeAudioStream' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    audioStreamReadersByHandle.delete(request.handle);
    bridge.closeAudioStream(request.handle, onDiagnostics);
    return null;
};

const handleClipAudio = (
    request: Extract<WorkerRequest, { operation: 'clipAudio' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    if (
        !(request.input instanceof Blob) ||
        !isUint32(request.trackIndex) ||
        !Number.isFinite(request.startSeconds) ||
        !Number.isFinite(request.endSeconds) ||
        request.startSeconds < 0 ||
        request.endSeconds <= request.startSeconds
    ) {
        throw new Error('Invalid FFmpeg audio clip request');
    }
    return bridge.clipAudio(
        openReader(request.input),
        request.trackIndex,
        request.startSeconds,
        request.endSeconds,
        (chunk) => reply(request, { type: 'chunk', chunk }, [chunk]),
        onDiagnostics
    );
};

const handleOpenVideoRemux = (
    request: Extract<WorkerRequest, { operation: 'openVideoRemux' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    if (!(request.input instanceof Blob) || !isUint32(request.trackIndex)) {
        throw new Error('Invalid FFmpeg video remux request');
    }
    const reader = openReader(request.input);
    const info = bridge.openVideoRemux(
        reader,
        request.trackIndex,
        (chunk) => reply(request, { type: 'chunk', chunk }, [chunk]),
        onDiagnostics
    );
    videoRemuxReadersByHandle.set(info.handle, reader);
    return info;
};

const handleReadVideoRemux = (
    request: Extract<WorkerRequest, { operation: 'readVideoRemux' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    const reader = videoRemuxReadersByHandle.get(request.handle);
    if (!reader) throw new Error('Unknown FFmpeg video remux handle');
    return bridge.readVideoRemux(
        request.handle,
        reader,
        (chunk) => reply(request, { type: 'chunk', chunk }, [chunk]),
        onDiagnostics
    );
};

const handleSeekVideoRemux = (
    request: Extract<WorkerRequest, { operation: 'seekVideoRemux' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    const reader = videoRemuxReadersByHandle.get(request.handle);
    if (!reader) throw new Error('Unknown FFmpeg video remux handle');
    if (!Number.isFinite(request.targetSeconds) || request.targetSeconds < 0) {
        throw new Error('Invalid FFmpeg video seek request');
    }
    bridge.seekVideoRemux(request.handle, reader, request.targetSeconds, onDiagnostics);
    return null;
};

const handleCloseVideoRemux = (
    request: Extract<WorkerRequest, { operation: 'closeVideoRemux' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    videoRemuxReadersByHandle.delete(request.handle);
    bridge.closeVideoRemux(request.handle, onDiagnostics);
    return null;
};

const handleRemuxVideoGop = (
    request: Extract<WorkerRequest, { operation: 'remuxVideoGop' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    if (
        !(request.input instanceof Blob) ||
        !isUint32(request.trackIndex) ||
        !Number.isFinite(request.targetSeconds) ||
        request.targetSeconds < 0
    ) {
        throw new Error('Invalid FFmpeg video GOP request');
    }
    return bridge.remuxVideoGop(
        openReader(request.input),
        request.trackIndex,
        request.targetSeconds,
        (chunk) => reply(request, { type: 'chunk', chunk }, [chunk]),
        onDiagnostics
    );
};

const handleExtractSubtitles = (
    request: Extract<WorkerRequest, { operation: 'extractSubtitles' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
) => {
    if (
        !(request.input instanceof Blob) ||
        !Array.isArray(request.trackKeys) ||
        !request.trackKeys.length ||
        request.trackKeys.some((trackKey) => !isUint32(trackKey)) ||
        new Set(request.trackKeys).size !== request.trackKeys.length
    ) {
        throw new Error('Invalid subtitle extraction request');
    }
    return bridge.extractSubtitles(
        openReader(request.input),
        request.trackKeys,
        (trackKey, chunk) => reply(request, { type: 'chunk', trackKey, chunk }, [chunk]),
        onDiagnostics
    );
};

const dispatchOperation = (
    request: Exclude<WorkerRequest, { operation: 'initialize' }>,
    bridge: NativeBridge,
    onDiagnostics: (diagnostics: FfmpegDiagnostics) => void
): { supported: true; result: unknown } | { supported: false } => {
    switch (request.operation) {
        case 'inspect':
            return { supported: true, result: bridge.inspect() };
        case 'openAudioStream':
            return { supported: true, result: handleOpenAudioStream(request, bridge, onDiagnostics) };
        case 'readAudioStream':
            return { supported: true, result: handleReadAudioStream(request, bridge, onDiagnostics) };
        case 'seekAudioStream':
            return { supported: true, result: handleSeekAudioStream(request, bridge, onDiagnostics) };
        case 'closeAudioStream':
            return { supported: true, result: handleCloseAudioStream(request, bridge, onDiagnostics) };
        case 'clipAudio':
            return { supported: true, result: handleClipAudio(request, bridge, onDiagnostics) };
        case 'openVideoRemux':
            return { supported: true, result: handleOpenVideoRemux(request, bridge, onDiagnostics) };
        case 'readVideoRemux':
            return { supported: true, result: handleReadVideoRemux(request, bridge, onDiagnostics) };
        case 'seekVideoRemux':
            return { supported: true, result: handleSeekVideoRemux(request, bridge, onDiagnostics) };
        case 'closeVideoRemux':
            return { supported: true, result: handleCloseVideoRemux(request, bridge, onDiagnostics) };
        case 'remuxVideoGop':
            return { supported: true, result: handleRemuxVideoGop(request, bridge, onDiagnostics) };
        case 'extractSubtitles':
            return { supported: true, result: handleExtractSubtitles(request, bridge, onDiagnostics) };
        default:
            return { supported: false };
    }
};

const handleRequest = async (request: WorkerRequest) => {
    if (
        typeof request !== 'object' ||
        request === null ||
        typeof request.sessionId !== 'string' ||
        !Number.isSafeInteger(request.requestId)
    ) {
        return;
    }
    let diagnostics: FfmpegDiagnostics = { messages: [], omittedMessages: 0 };
    const setDiagnostics = (value: FfmpegDiagnostics) => {
        diagnostics = value;
    };
    try {
        if (request.operation === 'initialize') {
            const result = await handleInitialize(request);
            reply(request, { ok: true, result, diagnostics });
            return;
        }
        if (request.sessionId !== sessionId || bridge === undefined) {
            throw new Error('Worker session identity mismatch');
        }
        const outcome = dispatchOperation(request, bridge, setDiagnostics);
        if (!outcome.supported) {
            reply(request, {
                ok: false,
                error: { code: 'unsupported', message: 'Unsupported FFmpeg operation' },
                diagnostics,
            });
            return;
        }
        reply(request, { ok: true, result: outcome.result, diagnostics });
    } catch (error) {
        reply(request, {
            ok: false,
            error: {
                code: request.operation === 'initialize' ? 'initialization' : 'native',
                message: error instanceof Error ? error.message : 'Unknown native error',
            },
            diagnostics,
        });
    }
};

scope.onmessage = ({ data }) => void handleRequest(data);
