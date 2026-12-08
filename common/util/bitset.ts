import type { AutoCopyableTracks, SeekableTracks } from '@project/common/settings';

export const isIncludedInBitset = (bitset: number, value: number) => ((bitset >> value) & 1) > 0;

export const isTrackSeekable = (seekable: SeekableTracks, track: number) => isIncludedInBitset(seekable, track);

export const isTrackAutoCopyable = (autoCopyableTracks: AutoCopyableTracks, track: number) =>
    isIncludedInBitset(autoCopyableTracks, track);
