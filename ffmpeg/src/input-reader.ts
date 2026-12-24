const maximumReadBytes = 64 * 1024;
const initialReadAheadBytes = 256 * 1024;
const maximumReadAheadBytes = 4 * 1024 * 1024;

export type InputReader = {
    readonly size: number;
    /** Return at most length bytes; reads at or beyond EOF return an empty array. */
    readAt(offset: number, length: number): Uint8Array;
};

/**
 * Seekable input with a 64 KiB read limit and adaptive browser read-ahead (256 KiB up to 4 MiB).
 * Random binary-search probes stay small (single read per probe) while sequential scans ramp to 4 MiB.
 */
export const createInputReader = (input: Blob, readSlice: (slice: Blob) => ArrayBuffer): InputReader => {
    const size = input.size;
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('Invalid input size');
    let cacheOffset = 0;
    let cache = new Uint8Array(0);
    let readAheadBytes = initialReadAheadBytes;
    let direction: 'forward' | 'backward' = 'forward';
    return {
        size,
        readAt(offset, length) {
            if (!Number.isSafeInteger(offset) || offset < 0) throw new RangeError('Invalid input offset');
            if (!Number.isSafeInteger(length) || length < 0 || length > maximumReadBytes) {
                throw new RangeError('Invalid input read size');
            }
            if (offset >= size || length === 0) return new Uint8Array();
            const count = Math.min(length, size - offset);
            const cacheEnd = cacheOffset + cache.byteLength;
            if (offset < cacheOffset || offset + count > cacheEnd) {
                // FileReaderSync crosses the browser's file boundary on each call.
                // Start small for random seeks/probes and double on contiguous runs (forward or backward).
                let sliceStart = offset;
                let sliceEnd: number;
                const backwardThreshold = direction === 'backward' ? readAheadBytes : initialReadAheadBytes;
                if (cache.byteLength && offset >= cacheOffset && offset <= cacheEnd) {
                    readAheadBytes =
                        direction === 'forward'
                            ? Math.min(maximumReadAheadBytes, readAheadBytes * 2)
                            : initialReadAheadBytes;
                    direction = 'forward';
                    sliceEnd = Math.min(size, offset + readAheadBytes);
                } else if (cache.byteLength && offset < cacheOffset && cacheOffset - offset <= backwardThreshold) {
                    readAheadBytes =
                        direction === 'backward'
                            ? Math.min(maximumReadAheadBytes, readAheadBytes * 2)
                            : initialReadAheadBytes;
                    direction = 'backward';
                    sliceEnd = Math.min(size, Math.max(offset + count, cacheOffset));
                    sliceStart = Math.max(0, Math.min(offset, sliceEnd - readAheadBytes));
                } else {
                    readAheadBytes = initialReadAheadBytes;
                    direction = 'forward';
                    sliceEnd = Math.min(size, offset + readAheadBytes);
                }
                const readCount = sliceEnd - sliceStart;
                const bytes = new Uint8Array(readSlice(input.slice(sliceStart, sliceEnd)));
                if (bytes.byteLength !== readCount) {
                    throw new Error('Input read returned an unexpected number of bytes');
                }
                cacheOffset = sliceStart;
                cache = bytes;
            }
            return cache.subarray(offset - cacheOffset, offset - cacheOffset + count);
        },
    };
};
