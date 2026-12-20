#ifndef ASB_AUDIO_CLIPPER_HPP
#define ASB_AUDIO_CLIPPER_HPP

#include "audio_transcoder.hpp"
#include "diagnostics.hpp"
#include "error.hpp"
#include "host_io.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/audio_fifo.h>
#include <libavutil/avutil.h>
#include <libavutil/samplefmt.h>
#include <libswresample/swresample.h>
}

namespace asb::detail {

/**
 * Captures one bounded [start_ms, end_ms) audio clip as WebM/Opus.
 *
 * The pipeline mirrors AudioTranscoder: seek near the capture start, decode forward,
 * resample to 48 kHz stereo, and stream the muxed output through the host. Samples
 * before the capture start are trimmed and encoding stops at the capture end, so the
 * reported duration is the exact captured sample count on the media timeline.
 */
struct AudioClipper {
    static constexpr int opus_sample_rate = 48000;
    static constexpr int opus_bit_rate = 96000;
    static constexpr int opus_compression_level = 4;
    static constexpr int output_channels = 2;
    static constexpr char cluster_time_limit_ms[] = "2000";
    /** Maximum duration of a clip (4 hours) */
    static constexpr double maximum_clip_duration_ms = 4ll * 60ll * 60ll * 1000ll;

    AVFormatContext* input = nullptr;
    AVIOContext* input_io = nullptr;
    AVCodecContext* decoder = nullptr;
    AVCodecContext* encoder = nullptr;
    AVFormatContext* output = nullptr;
    SwrContext* resampler = nullptr;
    AVChannelLayout resampler_layout = {};
    AVSampleFormat resampler_format = AV_SAMPLE_FMT_NONE;
    int resampler_sample_rate = 0;
    AVAudioFifo* fifo = nullptr;
    AVFrame* decoded = nullptr;
    AVFrame* converted = nullptr;
    AVFrame* encoded = nullptr;
    AVPacket* packet = nullptr;
    AVPacket* encoded_packet = nullptr;
    AVStream* input_stream = nullptr;
    uint32_t track_index = 0;
    int64_t origin = 0;
    int64_t clip_start = 0;
    int64_t clip_end = 0;
    int64_t written_samples = 0;
    int64_t source_position = 0;
    bool source_position_known = false;
    int64_t next_pts = 0;
    int64_t decoder_errors = 0;
    int64_t trimmed_samples = 0;

    ~AudioClipper() {
        char message[256] = {};
        if (this->decoder_errors > 0) {
            std::snprintf(message, sizeof(message), "Tolerated %lld audio decoder errors",
                          static_cast<long long>(this->decoder_errors));
            runtime_diagnostic(DiagnosticLevel::warning, message);
        }
        if (this->trimmed_samples > 0) {
            std::snprintf(message, sizeof(message), "Trimmed %lld samples before the capture start",
                          static_cast<long long>(this->trimmed_samples));
            runtime_diagnostic(DiagnosticLevel::trace, message);
        }
        if (this->output != nullptr && this->output->pb != nullptr) {
            av_freep(&this->output->pb->buffer);
            avio_context_free(&this->output->pb);
        }
        av_packet_free(&this->encoded_packet);
        av_packet_free(&this->packet);
        av_frame_free(&this->encoded);
        av_frame_free(&this->converted);
        av_frame_free(&this->decoded);
        av_audio_fifo_free(this->fifo);
        swr_free(&this->resampler);
        av_channel_layout_uninit(&this->resampler_layout);
        avcodec_free_context(&this->encoder);
        avcodec_free_context(&this->decoder);
        avformat_free_context(this->output);
        if (this->input != nullptr) {
            this->input->pb = nullptr;
            avformat_close_input(&this->input);
        }
        if (this->input_io != nullptr) {
            av_freep(&this->input_io->buffer);
            avio_context_free(&this->input_io);
        }
    }

    int drain_encoder() {
        int result;
        while ((result = avcodec_receive_packet(this->encoder, this->encoded_packet)) >= 0) {
            av_packet_rescale_ts(this->encoded_packet, this->encoder->time_base, this->output->streams[0]->time_base);
            this->encoded_packet->stream_index = 0;
            result = av_interleaved_write_frame(this->output, this->encoded_packet);
            av_packet_unref(this->encoded_packet);
            if (result < 0) return result;
        }
        return result == AVERROR(EAGAIN) || result == AVERROR_EOF ? 0 : result;
    }

    int encode_pending(bool final = false) {
        while (av_audio_fifo_size(this->fifo) >= this->encoder->frame_size ||
               (final && av_audio_fifo_size(this->fifo) > 0)) {
            const int samples = std::min(av_audio_fifo_size(this->fifo), this->encoder->frame_size);
            int result = prepare_frame(this->encoded, this->encoder, samples);
            if (result < 0) return result;
            if (av_audio_fifo_read(this->fifo, reinterpret_cast<void**>(this->encoded->extended_data), samples) !=
                samples) {
                return AVERROR(EIO);
            }
            this->encoded->pts = this->next_pts;
            this->next_pts += samples;
            result = avcodec_send_frame(this->encoder, this->encoded);
            if (result < 0) return result;
            result = drain_encoder();
            if (result < 0) return result;
        }
        return 0;
    }

    int append_samples(AVFrame* frame, int offset, int count) {
        if (count == 0) return 0;
        const int channels = this->encoder->ch_layout.nb_channels;
        const bool planar = av_sample_fmt_is_planar(this->encoder->sample_fmt);
        const int stride = av_get_bytes_per_sample(this->encoder->sample_fmt) * (planar ? 1 : channels);
        uint8_t* planes[AV_NUM_DATA_POINTERS] = {};
        for (int channel = 0; channel < (planar ? channels : 1); ++channel) {
            planes[channel] = frame->extended_data[channel] + offset * stride;
        }
        int result = av_audio_fifo_realloc(this->fifo, av_audio_fifo_size(this->fifo) + count);
        if (result < 0) return result;
        if (av_audio_fifo_write(this->fifo, reinterpret_cast<void**>(planes), count) != count) return AVERROR(EIO);
        this->written_samples += count;
        return encode_pending();
    }

    int append_silence(int64_t samples) {
        // The caller bounds silence by the remaining clip, so no independent cap is needed.
        while (samples > 0) {
            const int count = static_cast<int>(std::min<int64_t>(samples, this->encoder->frame_size));
            int result = prepare_frame(this->encoded, this->encoder, count);
            if (result < 0) return result;
            result = av_samples_set_silence(this->encoded->extended_data, 0, count,
                                           this->encoder->ch_layout.nb_channels, this->encoder->sample_fmt);
            if (result < 0) return result;
            result = append_samples(this->encoded, 0, count);
            if (result < 0) return result;
            samples -= count;
        }
        return 0;
    }

    /**
     * Append a converted frame at its media-timeline target, trimming everything before
     * clip_start and everything at or after clip_end. Gaps inside the clip keep the
     * timeline by inserting silence, matching the browser recording path.
     */
    int append_converted(int samples, int64_t target) {
        // Millisecond rounding can survive a remux into MP4's finer timestamp clock.
        // Allow at least that much jitter, while retaining real offsets and gaps.
        const int64_t tolerance = std::max<int64_t>(this->encoder->sample_rate / 1000,
            av_rescale_q(1, this->input_stream->time_base, this->encoder->time_base));
        // Keep the sample clock through container timestamp rounding, including
        // DTS's 512-sample frames at 48 kHz and TrueHD/MLP's shorter frames.
        if (this->source_position_known) {
            int64_t delta;
            if (__builtin_sub_overflow(target, this->source_position, &delta)) return AVERROR_INVALIDDATA;
            if (delta >= -tolerance && delta <= tolerance) target = this->source_position;
        }
        if (__builtin_add_overflow(target, static_cast<int64_t>(samples), &this->source_position)) {
            return AVERROR_INVALIDDATA;
        }
        this->source_position_known = true;
        if (target >= this->clip_end) return 0; // The clip is complete; trailing audio is not padded.
        int64_t difference;
        if (__builtin_sub_overflow(target, this->clip_start + this->written_samples, &difference)) {
            return AVERROR_INVALIDDATA;
        }
        if (difference > tolerance) {
            const int64_t fill =
                std::min<int64_t>(difference, this->clip_end - (this->clip_start + this->written_samples));
            if (fill > 0) {
                const int result = append_silence(fill);
                if (result < 0) return result;
            }
        }
        // Trim samples preceding the capture start, even within one timestamp tick.
        int skip = 0;
        if (target < this->clip_start || difference < -tolerance) {
            const int64_t head = difference < -tolerance ? -difference : this->clip_start - target;
            skip = difference <= -static_cast<int64_t>(samples)
                ? samples
                : static_cast<int>(std::min<int64_t>(head, samples));
        }
        const int64_t room = this->clip_end - (this->clip_start + this->written_samples);
        int64_t appendable = static_cast<int64_t>(samples) - skip;
        if (appendable > room) appendable = room;
        if (appendable <= 0) return 0;
        this->trimmed_samples += skip;
        return append_samples(this->converted, skip, static_cast<int>(appendable));
    }

    int drain_resampler() {
        if (this->resampler == nullptr) return 0;
        while (true) {
            const int capacity = static_cast<int>(swr_get_delay(this->resampler, this->encoder->sample_rate));
            if (capacity <= 0) return 0;
            int result = prepare_frame(this->converted, this->encoder, capacity);
            if (result < 0) return result;
            const int samples = swr_convert(this->resampler, this->converted->extended_data, capacity, nullptr, 0);
            if (samples <= 0) return samples;
            result = append_converted(samples,
                this->source_position_known ? this->source_position : this->clip_start + this->written_samples);
            if (result < 0) return result;
        }
    }

    int configure_resampler() {
        if (this->resampler != nullptr && this->resampler_sample_rate == this->decoded->sample_rate &&
            this->resampler_format == this->decoded->format &&
            av_channel_layout_compare(&this->resampler_layout, &this->decoded->ch_layout) == 0) {
            return 0;
        }

        // Drain the previous format before replacing its resampler, retaining its sample clock.
        int result = drain_resampler();
        if (result < 0) return result;
        swr_free(&this->resampler);
        av_channel_layout_uninit(&this->resampler_layout);
        result = av_channel_layout_copy(&this->resampler_layout, &this->decoded->ch_layout);
        if (result < 0) return result;
        this->resampler_format = static_cast<AVSampleFormat>(this->decoded->format);
        this->resampler_sample_rate = this->decoded->sample_rate;
        char layout[128] = {};
        av_channel_layout_describe(&this->resampler_layout, layout, sizeof(layout));
        const char* sample_format = av_get_sample_fmt_name(this->resampler_format);
        char message[512] = {};
        std::snprintf(message, sizeof(message),
                      "Decoded audio format: codec=%s, sample_rate=%d, sample_format=%s, channel_layout=%s",
                      avcodec_get_name(this->decoder->codec_id), this->resampler_sample_rate,
                      sample_format != nullptr ? sample_format : "unknown", layout);
        runtime_diagnostic(DiagnosticLevel::trace, message);
        result = swr_alloc_set_opts2(&this->resampler, &this->encoder->ch_layout, this->encoder->sample_fmt,
            this->encoder->sample_rate, &this->resampler_layout, this->resampler_format,
            this->resampler_sample_rate, 0, nullptr);
        return result < 0 ? result : swr_init(this->resampler);
    }

    int convert_frame() {
        int result = configure_resampler();
        if (result < 0) return result;
        const int64_t delay = swr_get_delay(this->resampler, this->resampler_sample_rate);
        const int capacity = static_cast<int>(av_rescale_rnd(delay + this->decoded->nb_samples,
            this->encoder->sample_rate, this->resampler_sample_rate, AV_ROUND_UP));
        result = prepare_frame(this->converted, this->encoder, capacity);
        if (result < 0) return result;
        const int samples = swr_convert(this->resampler, this->converted->extended_data, capacity,
            const_cast<const uint8_t**>(this->decoded->extended_data), this->decoded->nb_samples);
        if (samples <= 0) return samples;

        int64_t target = this->source_position_known ? this->source_position : this->clip_start + this->written_samples;
        if (this->decoded->best_effort_timestamp != AV_NOPTS_VALUE) {
            const int64_t timestamp = av_rescale_q(this->decoded->best_effort_timestamp,
                this->input_stream->time_base, this->encoder->time_base);
            const int64_t delay_samples = av_rescale_q(delay, AVRational{1, this->resampler_sample_rate},
                this->encoder->time_base);
            // av_rescale_q returns INT64_MIN when the input cannot fit the output clock.
            if (timestamp == AV_NOPTS_VALUE || delay_samples == AV_NOPTS_VALUE ||
                __builtin_sub_overflow(timestamp, this->origin, &target) ||
                __builtin_sub_overflow(target, delay_samples, &target)) {
                return AVERROR_INVALIDDATA;
            }
        }
        return append_converted(samples, target);
    }

    // Like the ffmpeg CLI, skip corrupt input: the next frame's timestamp fills its gap with silence.
    int tolerate_decode_error(int result) {
        if (result == AVERROR(ENOMEM)) return result;
        ++this->decoder_errors;
        return 0;
    }

    int receive_frames() {
        while (true) {
            int result = avcodec_receive_frame(this->decoder, this->decoded);
            if (result == AVERROR(EAGAIN) || result == AVERROR_EOF) return 0;
            result = result < 0 ? tolerate_decode_error(result) : convert_frame();
            if (result < 0) return result;
        }
    }

    int finish() {
        int result = avcodec_send_packet(this->decoder, nullptr);
        if (result < 0 && result != AVERROR_EOF) return result;
        result = receive_frames();
        if (result < 0) return result;
        result = drain_resampler();
        if (result < 0) return result;
        result = encode_pending(true);
        if (result < 0) return result;
        result = avcodec_send_frame(this->encoder, nullptr);
        if (result < 0) return result;
        result = drain_encoder();
        return result < 0 ? result : av_write_trailer(this->output);
    }
    // Each stage returns 0 or the result of fail(), leaving partially created resources to the destructor.

    int open_input(InputBuffer* input_buffer) {
        auto* io_buffer = static_cast<uint8_t*>(av_malloc(io_buffer_bytes));
        if (io_buffer == nullptr) return fail("Unable to allocate FFmpeg input buffer", AVERROR(ENOMEM));
        this->input_io = avio_alloc_context(io_buffer, io_buffer_bytes, 0, input_buffer,
            read_input, nullptr, seek_input);
        if (this->input_io == nullptr) {
            av_free(io_buffer);
            return fail("Unable to create FFmpeg input context", AVERROR(ENOMEM));
        }
        this->input = avformat_alloc_context();
        if (this->input == nullptr) return fail("Unable to allocate FFmpeg input format", AVERROR(ENOMEM));
        this->input->pb = this->input_io;
        this->input->flags |= AVFMT_FLAG_CUSTOM_IO;
        const int result = avformat_open_input(&this->input, nullptr, nullptr, nullptr);
        return result < 0 ? fail("Could not open input", result) : 0;
    }

    static bool is_playback_video(const AVStream* stream) {
        return stream->codecpar->codec_type == AVMEDIA_TYPE_VIDEO &&
            !(stream->disposition & AV_DISPOSITION_ATTACHED_PIC);
    }

    int select_track(uint32_t track_index) {
        this->track_index = track_index;
        uint32_t audio_count = 0;
        for (unsigned int index = 0; index < this->input->nb_streams; ++index) {
            auto* stream = this->input->streams[index];
            if (stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO && audio_count++ == track_index) {
                this->input_stream = stream;
            } else {
                // The played video must be kept, so that timestamps do not drift
                if (!is_playback_video(stream))
                    stream->discard = AVDISCARD_ALL;
                // Free extra data of non-selected streams to conserve memory
                av_freep(&stream->codecpar->extradata);
                stream->codecpar->extradata_size = 0;
            }
        }
        if (this->input_stream == nullptr) return fail("The requested audio track does not exist", AVERROR(EINVAL));
        const int result = avformat_find_stream_info(this->input, nullptr);
        if (result < 0) return fail("Could not read input stream information", result);
        for (unsigned int index = 0; index < this->input->nb_streams; ++index) {
            auto* stream = this->input->streams[index];
            if (stream != this->input_stream) stream->discard = AVDISCARD_ALL;
        }
        return 0;
    }

    int open_decoder() {
        const auto* codec = avcodec_find_decoder(this->input_stream->codecpar->codec_id);
        if (codec == nullptr) return fail("The selected audio codec is not available", AVERROR_DECODER_NOT_FOUND);
        this->decoder = avcodec_alloc_context3(codec);
        if (this->decoder == nullptr) return fail("Unable to allocate the audio decoder", AVERROR(ENOMEM));
        int result = avcodec_parameters_to_context(this->decoder, this->input_stream->codecpar);
        if (result < 0) return fail("Could not configure audio decoder", result);
        this->decoder->pkt_timebase = this->input_stream->time_base;
        result = avcodec_open2(this->decoder, codec, nullptr);
        return result < 0 ? fail("Could not open audio decoder", result) : 0;
    }

    int open_output() {
        int result = avformat_alloc_output_context2(&this->output, nullptr, "webm", nullptr);
        if (result < 0 || this->output == nullptr) {
            return fail("Could not create audio output", result < 0 ? result : AVERROR(ENOMEM));
        }
        const auto* codec = avcodec_find_encoder_by_name("libopus");
        if (codec == nullptr) return fail("The audio encoder is not available", AVERROR_ENCODER_NOT_FOUND);
        auto* output_stream = avformat_new_stream(this->output, nullptr);
        this->encoder = avcodec_alloc_context3(codec);
        if (output_stream == nullptr || this->encoder == nullptr) {
            return fail("Unable to allocate the audio encoder", AVERROR(ENOMEM));
        }
        this->encoder->codec_type = AVMEDIA_TYPE_AUDIO;
        this->encoder->codec_id = AV_CODEC_ID_OPUS;
        this->encoder->sample_rate = opus_sample_rate;
        this->encoder->sample_fmt = AV_SAMPLE_FMT_FLT;
        this->encoder->bit_rate = opus_bit_rate;
        this->encoder->compression_level = opus_compression_level;
        av_channel_layout_default(&this->encoder->ch_layout, output_channels);
        this->encoder->time_base = AVRational{1, this->encoder->sample_rate};
        if (this->output->oformat->flags & AVFMT_GLOBALHEADER) this->encoder->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
        result = avcodec_open2(this->encoder, codec, nullptr);
        if (result < 0) return fail("Could not open audio encoder", result);
        result = avcodec_parameters_from_context(output_stream->codecpar, this->encoder);
        if (result < 0) return fail("Could not configure audio output", result);
        output_stream->time_base = this->encoder->time_base;
        auto* output_buffer = static_cast<uint8_t*>(av_malloc(io_buffer_bytes));
        if (output_buffer == nullptr) return fail("Could not allocate audio output buffer", AVERROR(ENOMEM));
        this->output->pb = avio_alloc_context(output_buffer, io_buffer_bytes, 1, &this->track_index,
            nullptr, write_output, nullptr);
        if (this->output->pb == nullptr) {
            av_free(output_buffer);
            return fail("Could not create audio output context", AVERROR(ENOMEM));
        }
        this->output->flags |= AVFMT_FLAG_CUSTOM_IO | AVFMT_FLAG_FLUSH_PACKETS;
        return 0;
    }

    int allocate_buffers() {
        this->fifo = av_audio_fifo_alloc(this->encoder->sample_fmt, this->encoder->ch_layout.nb_channels,
            this->encoder->frame_size);
        this->decoded = av_frame_alloc();
        this->converted = av_frame_alloc();
        this->encoded = av_frame_alloc();
        this->packet = av_packet_alloc();
        this->encoded_packet = av_packet_alloc();
        if (this->fifo == nullptr || this->decoded == nullptr || this->converted == nullptr ||
            this->encoded == nullptr || this->packet == nullptr || this->encoded_packet == nullptr) {
            return fail("Unable to allocate audio frames", AVERROR(ENOMEM));
        }
        return 0;
    }

    /** Normalize the media origin exactly like the transcoder, without reading the first packet. */
    int resolve_origin() {
        const bool has_video = std::any_of(this->input->streams, this->input->streams + this->input->nb_streams,
            is_playback_video);
        // Audio-only inputs retain their existing normalization.
        if (!has_video && this->input->start_time != AV_NOPTS_VALUE) {
            this->origin = std::min<int64_t>(0,
                av_rescale_q(this->input->start_time, AV_TIME_BASE_Q, this->encoder->time_base));
            if (this->origin == AV_NOPTS_VALUE) return fail("Invalid audio timeline", AVERROR_INVALIDDATA);
        }
        return 0;
    }

    int seek_to_capture_start() {
        const int64_t timestamp =
            av_rescale_q(this->clip_start + this->origin, this->encoder->time_base, this->input_stream->time_base);
        const int result = av_seek_frame(this->input, static_cast<int>(this->input_stream->index), timestamp,
            AVSEEK_FLAG_BACKWARD);
        if (result < 0 && result != AVERROR_EOF) {
            runtime_diagnostic(DiagnosticLevel::warning,
                "Could not seek to the capture start; decoding from the beginning");
        }
        return 0;
    }

    int write_header() {
        // Reserve a Duration element for the exact clip; the caller patches it with the sample duration.
        const double seconds = static_cast<double>(this->clip_end - this->clip_start) / this->encoder->sample_rate;
        this->output->duration = std::max<int64_t>(1, static_cast<int64_t>(std::llround(seconds * AV_TIME_BASE)));
        AVDictionary* options = nullptr;
        av_dict_set(&options, "cluster_time_limit", cluster_time_limit_ms, 0);
        const int result = avformat_write_header(this->output, &options);
        av_dict_free(&options);
        if (result < 0) return fail("Could not write audio output header", result);
        avio_flush(this->output->pb);
        return 0;
    }

    int open(InputBuffer* input_buffer, uint32_t track_index, double start_ms, double end_ms) {
        if (open_input(input_buffer) < 0 || select_track(track_index) < 0 || open_decoder() < 0 || open_output() < 0) {
            return -1;
        }
        if (allocate_buffers() < 0) return -1;
        if (resolve_origin() < 0) return -1;
        this->clip_start = av_rescale_q_rnd(static_cast<int64_t>(start_ms) * 1000, AV_TIME_BASE_Q,
            this->encoder->time_base, AV_ROUND_NEAR_INF);
        this->clip_end = av_rescale_q_rnd(static_cast<int64_t>(end_ms) * 1000, AV_TIME_BASE_Q,
            this->encoder->time_base, AV_ROUND_NEAR_INF);
        if (this->seek_to_capture_start() < 0) return -1;
        return this->write_header();
    }

    int process_packets() {
        int result = 0;
        while ((result = av_read_frame(this->input, this->packet)) >= 0) {
            if (this->packet->stream_index == this->input_stream->index) {
                // The decoder starts empty, and receive_frames() drains it after each packet.
                // Once receive returns EAGAIN, FFmpeg guarantees send will not return EAGAIN.
                // Preserve this invariant if packet processing changes.
                result = avcodec_send_packet(this->decoder, this->packet);
                if (result < 0) result = tolerate_decode_error(result);
                if (result >= 0) result = receive_frames();
            }
            av_packet_unref(this->packet);
            if (result < 0) return fail("Could not capture audio", result);
            if (this->clip_start + this->written_samples >= this->clip_end) return 0; // Capture complete.
        }
        return result == AVERROR_EOF ? 0 : fail("Could not read audio packets", result);
    }

    int finalize() {
        const int result = finish();
        if (result < 0) return fail("Could not finish audio output", result);
        avio_flush(this->output->pb);
        if (this->output->pb->error < 0) return fail("Could not deliver audio output", this->output->pb->error);
        if (this->next_pts == 0) return fail("The audio track contains no decodable audio", AVERROR_INVALIDDATA);
        return 0;
    }
};

inline double capture_audio(double input_size, uint32_t track_index, double start_ms, double end_ms) noexcept {
    if (!std::isfinite(input_size) || input_size <= 0 || input_size > javascript_max_safe_integer ||
        std::floor(input_size) != input_size) {
        return fail("Invalid audio capture arguments", AVERROR(EINVAL));
    }
    if (!std::isfinite(start_ms) || start_ms < 0 || !std::isfinite(end_ms) || end_ms <= start_ms ||
        end_ms > javascript_max_safe_integer || end_ms - start_ms > AudioClipper::maximum_clip_duration_ms) {
        return fail("Invalid audio capture range", AVERROR(EINVAL));
    }
    last_error.clear();
    InputBuffer input_buffer{static_cast<int64_t>(input_size)};
    AudioClipper clip;
    if (clip.open(&input_buffer, track_index, start_ms, end_ms) < 0) return -1;
    if (clip.process_packets() < 0 || clip.finalize() < 0) return -1;
    return static_cast<double>(clip.written_samples) / clip.encoder->sample_rate;
}

} // namespace asb::detail

#endif
