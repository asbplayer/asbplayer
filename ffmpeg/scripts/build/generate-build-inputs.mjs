import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { packageRoot, readJson } from '../lib.mjs';
import { runtimeVersion } from '../release-names.mjs';

const config = await readJson(resolve(packageRoot, 'build-config.json'));
const buildDirectory = resolve(packageRoot, '.cache', 'build');
const positiveInteger = (name, value) => {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive safe integer`);
    return value;
};

const ffmpegConfigureArguments = [
    '--disable-all',
    '--disable-autodetect',
    '--target-os=none',
    '--arch=wasm32',
    '--enable-cross-compile',
    '--enable-version3',
    '--disable-debug',
    '--disable-pthreads',
    '--enable-small',
    '--disable-network',
    '--disable-iconv',
    '--enable-avcodec',
    '--enable-avformat',
    '--enable-swresample',
    '--enable-decoder=ac3',
    '--enable-decoder=eac3',
    '--enable-decoder=dca',
    '--enable-decoder=truehd',
    '--enable-decoder=mlp',
    '--enable-decoder=pcm_bluray',
    '--enable-decoder=aac_latm',

    // Additional audio decoders for automatic unsupported-audio fallback (when a browser cannot play
    // formats like Vorbis/ALAC/WavPack/TTA/PCM) and for explicit audio track selection or remuxed video.
    '--enable-decoder=aac,libopus,mp3float,mp2float,mp1float,flac,vorbis,alac,wavpack',
    '--enable-decoder=pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_u8',
    '--enable-decoder=pcm_f32le,pcm_f32be,pcm_f64le,pcm_f64be',
    '--enable-decoder=pcm_alaw,pcm_mulaw,tta,adpcm_ms,adpcm_ima_wav',

    '--enable-libopus',
    '--enable-zlib',
    '--enable-encoder=libopus',
    '--enable-decoder=ass,ssa,subrip,text,webvtt,movtext',
    '--enable-decoder=pgssub,dvdsub,dvbsub',
    '--enable-encoder=text,png',
    '--enable-muxer=srt',
    '--enable-demuxer=matroska',
    '--enable-demuxer=mov',
    '--enable-demuxer=mpegts',
    '--enable-demuxer=mp3',
    '--enable-demuxer=wav',
    '--enable-demuxer=flac',
    '--enable-demuxer=ogg',
    '--enable-demuxer=aac',
    // Raw DTS/TrueHD probes let mpegts identify stream_type 0x82/0x83 in plain .ts files without an HDMV descriptor.
    '--enable-demuxer=dts',
    '--enable-demuxer=truehd',
    '--enable-muxer=webm',
    '--enable-muxer=mp4',
    '--extra-cflags=-I/build/opus/include -I/build/zlib/include',
    '--extra-ldflags=-L/build/opus/lib -L/build/zlib/lib',
    '--pkg-config-flags=--static',
    '--pkg-config=sh /src/asbplayer/opus-pkg-config.sh',
    '--enable-parser=ac3',
    '--enable-parser=dca',
    '--enable-parser=mlp',
    '--enable-parser=mpegaudio',
    '--enable-parser=aac',
    '--enable-parser=aac_latm',
    '--enable-parser=flac',
    '--enable-parser=opus',
    '--enable-parser=dvbsub',
    '--enable-parser=h264',
    '--enable-parser=hevc',
    '--enable-bsf=extract_extradata',
    '--nm=emnm',
    '--ar=emar',
    '--ranlib=emranlib',
    '--cc=emcc',
    '--cxx=em++',
    '--objcc=emcc',
    '--dep-cc=emcc',
];

const header = `#ifndef ASB_BUILD_CONFIG_HPP
#define ASB_BUILD_CONFIG_HPP

#define ASB_RUNTIME_VERSION ${JSON.stringify(runtimeVersion)}

#endif
`;
const dockerArguments = [
    `ASB_EMSDK_IMAGE=${config.toolchain.container}`,
    `ASB_INITIAL_MEMORY_BYTES=${positiveInteger('limits.initialMemoryBytes', config.limits.initialMemoryBytes)}`,
    `ASB_MAXIMUM_MEMORY_BYTES=${positiveInteger('limits.maximumMemoryBytes', config.limits.maximumMemoryBytes)}`,
    `ASB_STACK_BYTES=${positiveInteger('limits.stackBytes', config.limits.stackBytes)}`,
];

await mkdir(buildDirectory, { recursive: true });
await Promise.all([
    writeFile(resolve(buildDirectory, 'asb-build-config.hpp'), header),
    writeFile(resolve(buildDirectory, 'ffmpeg-configure-args'), `${ffmpegConfigureArguments.join('\n')}\n`),
    writeFile(resolve(buildDirectory, 'docker-build-args'), `${dockerArguments.join('\n')}\n`),
    writeFile(resolve(buildDirectory, 'platform'), `${config.toolchain.platform}\n`),
]);
