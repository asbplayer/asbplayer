import type ByteReader from '@project/common/media-probe/byte-reader';
import { ebmlHeaderId, ebmlHeaderIdBytes } from '@project/common/media-probe/ebml';
import {
    isoBmffBoxTypeBytes,
    isoBmffBoxTypeOffset,
    isoBmffTopLevelBoxTypes,
} from '@project/common/media-probe/iso-bmff';
import { asbTrace } from '@project/common/util/log';

type ContainerFormat = 'matroska' | 'iso-bmff';

/** Share an in-flight container probe across concurrent callers without letting one caller's abort cancel another's wait. */
export const memoizeProbeByBlob = <T>(probe: (blob: Blob) => Promise<T>) => {
    const pendingByBlob = new WeakMap<Blob, Promise<T>>();
    return (blob: Blob, signal?: AbortSignal): Promise<T> => {
        if (signal?.aborted) return Promise.reject(signal.reason);
        let pending = pendingByBlob.get(blob);
        if (!pending) {
            pending = probe(blob).catch((error) => {
                pendingByBlob.delete(blob);
                throw error;
            });
            pendingByBlob.set(blob, pending);
        }
        if (!signal) return pending;

        return new Promise((resolve, reject) => {
            const onAbort = () => reject(signal.reason);
            signal.addEventListener('abort', onAbort, { once: true });
            void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
        });
    };
};

// A video element, since this is asked about video containers as well as audio/video codecs.
let probeElement: HTMLVideoElement | undefined;

export const browserCanPlayType = (mimeType: string): boolean => {
    if (typeof document === 'undefined') return false;
    probeElement = probeElement ?? document.createElement('video');
    const result = probeElement.canPlayType(mimeType);
    asbTrace('media/probe', 'Browser media capability check', { mimeType, result });
    return result !== '';
};

/** Sniff the container signature once so probes never fall through to unrelated formats. */
export const sniffContainer = async (reader: ByteReader): Promise<ContainerFormat | undefined> => {
    if ((await reader.unsignedInt(0, ebmlHeaderIdBytes)) === ebmlHeaderId) return 'matroska';
    const boxType = await reader.ascii(isoBmffBoxTypeOffset, isoBmffBoxTypeBytes);
    if (boxType && isoBmffTopLevelBoxTypes.includes(boxType)) return 'iso-bmff';
};
