import { ffmpegSubtitleFormats } from '@project/ffmpeg/protocol';

const videoFileTypes = {
    'video/x-matroska': ['.mkv'],
    'video/mp4': ['.mp4', '.m4v'],
    'video/mp2t': ['.ts', '.m2ts', '.mts'],
    'video/x-msvideo': ['.avi'],
    'video/webm': ['.webm'],
};

const audioFileTypes = {
    'audio/mpeg': ['.mp3'],
    'audio/mp4': ['.m4a', '.m4b'],
    'audio/aac': ['.aac'],
    'audio/flac': ['.flac'],
    'audio/ogg': ['.ogg', '.opus'],
    'audio/wav': ['.wav'],
};

const subtitleFileTypes = {
    [ffmpegSubtitleFormats.text.mimeType]: [`.${ffmpegSubtitleFormats.text.extension}`],
    'text/x-ssa': ['.ass'],
    'text/vtt': ['.vtt', '.nfvtt'],
    'application/x-pgs': ['.sup'],
    [ffmpegSubtitleFormats.image.mimeType]: [`.${ffmpegSubtitleFormats.image.extension}`],
    'application/ttml+xml': ['.nfimsc', '.dfxp', '.ttml2'],
    'application/xml': ['.ytxml', '.ytsrv3'],
    'application/json': ['.bbjson'],
};

export const videoExtensions = Object.values(videoFileTypes).flat();
export const audioExtensions = Object.values(audioFileTypes).flat();
export const subtitleExtensions = Object.values(subtitleFileTypes).flat();
export const mediaFileTypes: Record<string, string[]> = { ...videoFileTypes, ...audioFileTypes, ...subtitleFileTypes };
export const inputAcceptFileExtensions = [...subtitleExtensions, ...audioExtensions, ...videoExtensions].join(',');
