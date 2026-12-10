export type TimestampBound = 'after' | 'at-or-after';

export const firstTimestampIndex = <T>(
    values: readonly T[],
    timestampMs: number,
    timestampOf: (value: T) => number,
    bound: TimestampBound
): number => {
    let low = 0;
    let high = values.length;
    while (low < high) {
        const middle = low + Math.floor((high - low) / 2);
        const valueTimestamp = timestampOf(values[middle]);
        if (valueTimestamp < timestampMs || (bound === 'after' && valueTimestamp === timestampMs)) low = middle + 1;
        else high = middle;
    }
    return low;
};

export const advanceTimestampIndex = <T>(
    values: readonly T[],
    index: number,
    timestampMs: number,
    timestampOf: (value: T) => number
): number => {
    while (index < values.length && timestampOf(values[index]) <= timestampMs) index++;
    return index;
};
