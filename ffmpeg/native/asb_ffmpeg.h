#ifndef ASB_FFMPEG_H
#define ASB_FFMPEG_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
#define ASB_NOEXCEPT noexcept
extern "C" {
#else
#define ASB_NOEXCEPT
#endif

/*
 * C/WASM ABI boundary conventions:
 * - Byte sizes cross as `double` to preserve safe integer positions beyond 4 GiB without BigInt.
 * - Timestamps and durations cross as `double` seconds (avoiding `int64_t`/BigInt marshaling and
 *   matching WebM/MSE seconds); native implementations convert to `int64_t` FFmpeg ticks internally.
 */
const char* asb_runtime_info_json(void) ASB_NOEXCEPT;

const char* asb_extract_subtitles(double input_size, const uint32_t* track_keys, size_t count) ASB_NOEXCEPT;

const char* asb_audio_stream_open(double input_size, uint32_t track_index) ASB_NOEXCEPT;
const char* asb_audio_stream_read(uint32_t handle) ASB_NOEXCEPT;
int asb_audio_stream_seek(uint32_t handle, double target_seconds) ASB_NOEXCEPT;
void asb_audio_stream_close(uint32_t handle) ASB_NOEXCEPT;
double asb_clip_audio(double input_size, uint32_t track_index, double start_seconds, double end_seconds) ASB_NOEXCEPT;
const char* asb_video_remux_open(double input_size, uint32_t track_index) ASB_NOEXCEPT;
const char* asb_video_remux_read(uint32_t handle) ASB_NOEXCEPT;
int asb_video_remux_seek(uint32_t handle, double target_seconds) ASB_NOEXCEPT;
void asb_video_remux_close(uint32_t handle) ASB_NOEXCEPT;
const char* asb_video_remux_gop(double input_size, uint32_t track_index, double target_seconds) ASB_NOEXCEPT;
const char* asb_last_error(void) ASB_NOEXCEPT;

#ifdef __cplusplus
}
#endif
#undef ASB_NOEXCEPT

#endif
