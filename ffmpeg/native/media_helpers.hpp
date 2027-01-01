#ifndef ASB_MEDIA_HELPERS_HPP
#define ASB_MEDIA_HELPERS_HPP

#include "error.hpp"
#include "host_io.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <map>
#include <memory>
#include <string>

extern "C" {
#include <libavcodec/packet.h>
#include <libavformat/avformat.h>
#include <libavutil/avstring.h>
}

namespace asb::detail {

inline constexpr double maximum_duration_seconds = 1e9;
inline constexpr double start_of_stream_epsilon_seconds = 0.001;
inline constexpr int64_t mpegts_probe_size_bytes = 16 * 1024 * 1024;

inline bool valid_input_size(double input_size) {
    return std::isfinite(input_size) && input_size > 0 && input_size <= javascript_max_safe_integer &&
           std::floor(input_size) == input_size;
}

inline bool valid_timestamp_seconds(double seconds) {
    return std::isfinite(seconds) && seconds >= 0 && seconds <= maximum_duration_seconds;
}

inline double sanitize_json_seconds(double seconds) {
    return std::isfinite(seconds) && seconds > 0 ? std::min(seconds, maximum_duration_seconds) : 0.0;
}

inline bool is_playback_video(const AVStream* stream) {
    return stream->codecpar->codec_type == AVMEDIA_TYPE_VIDEO &&
           !(stream->disposition & AV_DISPOSITION_ATTACHED_PIC);
}

inline bool is_mpegts_format(const AVFormatContext* format) {
    return format != nullptr && format->iformat != nullptr && format->iformat->name != nullptr &&
           av_match_name("mpegts", format->iformat->name) != 0;
}

inline void configure_mpegts_probe(AVFormatContext* format) {
    if (is_mpegts_format(format) && format->probesize < mpegts_probe_size_bytes) {
        format->probesize = mpegts_probe_size_bytes;
    }
}

/**
 * Resolves the shared MPEG-TS timeline origin in AV_TIME_BASE microseconds across video, audio,
 * and subtitle operations. Prefers `format->start_time` (including negative values) and falls back
 * to the earliest playback video/audio stream start_time so sparse subtitle streams cannot skew it.
 */
inline int64_t resolve_mpegts_origin_us(const AVFormatContext* format) {
    if (format == nullptr) return AV_NOPTS_VALUE;
    if (format->start_time != AV_NOPTS_VALUE) return format->start_time;
    int64_t min_start_us = AV_NOPTS_VALUE;
    for (unsigned index = 0; index < format->nb_streams; ++index) {
        const AVStream* stream = format->streams[index];
        if (!is_playback_video(stream) && stream->codecpar->codec_type != AVMEDIA_TYPE_AUDIO) continue;
        if (stream->start_time == AV_NOPTS_VALUE || stream->time_base.num <= 0 || stream->time_base.den <= 0) {
            continue;
        }
        const int64_t start_us = av_rescale_q(stream->start_time, stream->time_base, AV_TIME_BASE_Q);
        if (start_us == AV_NOPTS_VALUE) continue;
        min_start_us = min_start_us == AV_NOPTS_VALUE ? start_us : std::min(min_start_us, start_us);
    }
    return min_start_us;
}

struct StreamOutputSink {
    uint32_t handle = 0;
    bool emit = true;
};

inline int write_stream_output(void* opaque, const uint8_t* buffer, int length) {
    auto* sink = static_cast<StreamOutputSink*>(opaque);
    if (!sink->emit) return length;
    return asb_write_output(sink->handle, buffer, length) == length ? length : AVERROR(EIO);
}

inline void close_custom_input(AVFormatContext*& input, AVIOContext*& input_io) {
    if (input != nullptr) {
        input->pb = nullptr;
        avformat_close_input(&input);
    }
    if (input_io != nullptr) {
        av_freep(&input_io->buffer);
        avio_context_free(&input_io);
    }
}

inline int open_custom_input(InputBuffer& input_buffer, int64_t size, AVIOContext*& input_io,
                             AVFormatContext*& input) {
    input_buffer = InputBuffer{size, 0};
    auto* io_buffer = static_cast<uint8_t*>(av_malloc(io_buffer_bytes));
    if (io_buffer == nullptr) return fail("Unable to allocate FFmpeg input buffer", AVERROR(ENOMEM));
    input_io = avio_alloc_context(io_buffer, io_buffer_bytes, 0, &input_buffer, read_input, nullptr, seek_input);
    if (input_io == nullptr) {
        av_free(io_buffer);
        return fail("Unable to create FFmpeg input context", AVERROR(ENOMEM));
    }
    input = avformat_alloc_context();
    if (input == nullptr) {
        close_custom_input(input, input_io);
        return fail("Unable to allocate FFmpeg input format", AVERROR(ENOMEM));
    }
    input->pb = input_io;
    input->flags |= AVFMT_FLAG_CUSTOM_IO;
    const int result = avformat_open_input(&input, nullptr, nullptr, nullptr);
    if (result < 0) {
        close_custom_input(input, input_io);
        return fail("Could not open input", result);
    }
    return 0;
}

inline void close_custom_output(AVFormatContext*& output) {
    if (output == nullptr) return;
    if (output->pb != nullptr) {
        av_freep(&output->pb->buffer);
        avio_context_free(&output->pb);
    }
    avformat_free_context(output);
    output = nullptr;
}

inline int attach_custom_output(AVFormatContext* output, StreamOutputSink& sink) {
    auto* output_buffer = static_cast<uint8_t*>(av_malloc(io_buffer_bytes));
    if (output_buffer == nullptr) return fail("Unable to allocate FFmpeg output buffer", AVERROR(ENOMEM));
    output->pb = avio_alloc_context(output_buffer, io_buffer_bytes, 1, &sink, nullptr, write_stream_output, nullptr);
    if (output->pb == nullptr) {
        av_free(output_buffer);
        return fail("Unable to initialize FFmpeg output I/O", AVERROR(ENOMEM));
    }
    output->flags |= AVFMT_FLAG_CUSTOM_IO;
    return 0;
}

inline double resolve_stream_duration_seconds(const AVFormatContext* input, const AVStream* stream,
                                              double origin_seconds) {
    if (stream->duration != AV_NOPTS_VALUE && stream->duration > 0 && stream->time_base.num > 0 &&
        stream->time_base.den > 0) {
        double duration = stream->duration * av_q2d(stream->time_base);
        if (stream->start_time != AV_NOPTS_VALUE) {
            const double offset = stream->start_time * av_q2d(stream->time_base) - origin_seconds;
            duration += std::max(0.0, offset);
        }
        return duration;
    }
    if (input->duration != AV_NOPTS_VALUE && input->duration > 0) {
        return static_cast<double>(input->duration) / AV_TIME_BASE;
    }
    return 0.0;
}

template <typename Session>
struct SessionTable {
    std::map<uint32_t, std::unique_ptr<Session>> sessions;
    uint32_t next_counter = 0;

    uint32_t allocate_handle() {
        do {
            ++this->next_counter;
        } while (this->next_counter == 0 || this->sessions.contains(this->next_counter));
        return this->next_counter;
    }

    Session* find(uint32_t handle) {
        const auto it = this->sessions.find(handle);
        return it == this->sessions.end() ? nullptr : it->second.get();
    }

    void insert(uint32_t handle, std::unique_ptr<Session> session) { this->sessions[handle] = std::move(session); }

    void erase(uint32_t handle) { this->sessions.erase(handle); }
};

inline std::string& stream_result_json_buffer() {
    static std::string result;
    return result;
}

inline const char* format_stream_open_json(uint32_t handle, double duration) {
    auto& json = stream_result_json_buffer();
    char buffer[128] = {};
    std::snprintf(buffer, sizeof(buffer), "{\"handle\":%u,\"duration\":%.6f}", handle, sanitize_json_seconds(duration));
    json = buffer;
    return json.c_str();
}

struct PacketDeleter {
    void operator()(AVPacket* packet) const noexcept { av_packet_free(&packet); }
};

using PacketPtr = std::unique_ptr<AVPacket, PacketDeleter>;

inline const char* format_stream_chunk_json(double start, double end, bool eof) {
    auto& json = stream_result_json_buffer();
    const double safe_start = sanitize_json_seconds(start);
    const double safe_end = std::max(safe_start, sanitize_json_seconds(end));
    char buffer[128] = {};
    std::snprintf(buffer, sizeof(buffer), "{\"start\":%.6f,\"end\":%.6f,\"eof\":%s}", safe_start, safe_end,
                  eof ? "true" : "false");
    json = buffer;
    return json.c_str();
}

inline const char* format_gop_json(double start, double end) {
    auto& json = stream_result_json_buffer();
    const double safe_start = sanitize_json_seconds(start);
    const double safe_end = std::max(safe_start, sanitize_json_seconds(end));
    char buffer[128] = {};
    std::snprintf(buffer, sizeof(buffer), "{\"start\":%.6f,\"end\":%.6f}", safe_start, safe_end);
    json = buffer;
    return json.c_str();
}

} // namespace asb::detail

#endif
