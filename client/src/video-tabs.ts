import type { SubtitleTrack, VideoTabModel } from '@project/common';

const subtitleTracksChanged = (a?: SubtitleTrack[], b?: SubtitleTrack[]) => {
    if (a === b) return false;
    if (a === undefined || b === undefined || a.length !== b.length) return true;
    return a.some((t, i) => t.trackNumber !== b[i].trackNumber || t.fileName !== b[i].fileName);
};

export const videoTabChanged = (t1: VideoTabModel, t2: VideoTabModel) =>
    t1.id !== t2.id ||
    t1.title !== t2.title ||
    t1.src !== t2.src ||
    t1.faviconUrl !== t2.faviconUrl ||
    t1.subscribed !== t2.subscribed ||
    t1.synced !== t2.synced ||
    t1.syncedTimestamp !== t2.syncedTimestamp ||
    t1.loadedSubtitles !== t2.loadedSubtitles ||
    subtitleTracksChanged(t1.subtitleTracks, t2.subtitleTracks);

export const videoTabsChanged = (current: VideoTabModel[] | undefined, next: VideoTabModel[]) =>
    current === undefined || current.length !== next.length || current.some((t, i) => videoTabChanged(t, next[i]));
