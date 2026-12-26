#ifndef ASB_AUDIO_STREAM_HPP
#define ASB_AUDIO_STREAM_HPP

#include "diagnostics.hpp"
#include "error.hpp"
#include "media_helpers.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <memory>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/audio_fifo.h>
#include <libavutil/avstring.h>
#include <libavutil/avutil.h>
#include <libavutil/samplefmt.h>
#include <libswresample/swresample.h>
}

namespace asb::detail {

inline int prepare_frame(AVFrame* frame, AVCodecContext* encoder, int samples) {
    av_frame_unref(frame);
    frame->format = encoder->sample_fmt;
    frame->sample_rate = encoder->sample_rate;
    frame->nb_samples = samples;
    const int result = av_channel_layout_copy(&frame->ch_layout, &encoder->ch_layout);
    return result < 0 ? result : av_frame_get_buffer(frame, 0);
}

/**
 * WebM/Opus audio transcoder backing both stateful playback streaming (`audio_stream_*`) and one-shot
 * clip extraction (`clip_audio`). Streaming keeps a handle-owned session at source-timeline timestamps
 * and emits ~2s WebM clusters per read so seeks preempt between chunks.
 */
struct AudioStreamSession {
    static constexpr int sample_rate = 48000;
    static constexpr int opus_bit_rate = 96000;
    static constexpr int opus_compression_level = 4;
    static constexpr int output_channels = 2;
    static constexpr int64_t chunk_target_samples = 2LL * sample_rate;
    static constexpr const char* cluster_time_limit_ms = "2000";
    static constexpr double seek_preroll_seconds = 0.25;
    static constexpr int64_t initial_alignment_tolerance_samples = sample_rate / 1000;
    static constexpr int64_t discontinuity_tolerance_samples = sample_rate / 20;
    static constexpr int64_t maximum_silence_samples = 120LL * sample_rate;

    InputBuffer input_buffer{0};
    StreamOutputSink output_sink{};

    AVFormatContext* input = nullptr;
    AVIOContext* input_io = nullptr;
    AVStream* input_stream = nullptr;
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

    int64_t origin_samples = 0;
    double total_seconds = 0;
    int64_t written_samples = 0;
    int64_t max_written_samples = INT64_MAX;
    int64_t next_pts_samples = 0;
    int64_t trim_before_samples = 0;
    int64_t source_position_samples = 0;
    int64_t last_written_dts_ms = AV_NOPTS_VALUE;
    int64_t chunk_min_pts_ms = AV_NOPTS_VALUE;
    int64_t chunk_max_end_ms = AV_NOPTS_VALUE;
    bool source_position_known = false;
    bool has_pending_packet = false;
    bool eof = false;
    int64_t decoder_errors = 0;
    int64_t silence_samples = 0;
    int64_t trimmed_samples = 0;

    ~AudioStreamSession() {
        char message[256] = {};
        if (this->decoder_errors > 0) {
            std::snprintf(message, sizeof(message), "Tolerated %lld audio decoder errors",
                          static_cast<long long>(this->decoder_errors));
            runtime_diagnostic(DiagnosticLevel::warning, message);
        }
        if (this->silence_samples > 0 || this->trimmed_samples > 0) {
            std::snprintf(message, sizeof(message),
                          "Audio timeline at %d Hz: inserted %lld silence samples, trimmed %lld samples", sample_rate,
                          static_cast<long long>(this->silence_samples),
                          static_cast<long long>(this->trimmed_samples));
            runtime_diagnostic(DiagnosticLevel::trace, message);
        }
        close_output();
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
        close_custom_input(this->input, this->input_io);
    }

    void close_output() { close_custom_output(this->output); }

    int open_input(int64_t size) { return open_custom_input(this->input_buffer, size, this->input_io, this->input); }

    int select_track(uint32_t track_index) {
        if (is_mpegts_format(this->input)) {
            const int result = avformat_find_stream_info(this->input, nullptr);
            if (result < 0) return fail("Could not read input stream information", result);
            uint32_t audio_count = 0;
            const AVStream* previous_audio = nullptr;
            for (unsigned int index = 0; index < this->input->nb_streams; ++index) {
                auto* stream = this->input->streams[index];
                // FFmpeg splits Blu-ray HDMV TrueHD (stream_type 0x83) into two AVStreams sharing one PID:
                // the TrueHD stream followed by its embedded AC-3 core. Skip the synthesized core stream
                // so audio track indexes stay aligned with the PMT elementary stream list.
                const bool is_bluray_truehd_core =
                    stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO &&
                    stream->codecpar->codec_id == AV_CODEC_ID_AC3 && previous_audio != nullptr &&
                    previous_audio->codecpar->codec_id == AV_CODEC_ID_TRUEHD && previous_audio->id == stream->id;
                if (stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO && !is_bluray_truehd_core) {
                    previous_audio = stream;
                    if (audio_count++ == track_index) {
                        this->input_stream = stream;
                        continue;
                    }
                }
                stream->discard = AVDISCARD_ALL;
                av_freep(&stream->codecpar->extradata);
                stream->codecpar->extradata_size = 0;
            }
            if (this->input_stream == nullptr) return fail("The requested audio track does not exist", AVERROR(EINVAL));
            if (this->input_stream->time_base.num <= 0 || this->input_stream->time_base.den <= 0) {
                return fail("Invalid audio stream time base", AVERROR_INVALIDDATA);
            }
            return 0;
        }
        uint32_t audio_count = 0;
        for (unsigned int index = 0; index < this->input->nb_streams; ++index) {
            auto* stream = this->input->streams[index];
            if (stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO && audio_count++ == track_index) {
                this->input_stream = stream;
            } else if (!is_playback_video(stream)) {
                // Keep playback video extradata intact until avformat_find_stream_info completes so
                // extract_extradata does not mistake length-prefixed MKV/MP4 video packets for Annex B.
                stream->discard = AVDISCARD_ALL;
                av_freep(&stream->codecpar->extradata);
                stream->codecpar->extradata_size = 0;
            }
        }
        if (this->input_stream == nullptr) return fail("The requested audio track does not exist", AVERROR(EINVAL));
        const int result = avformat_find_stream_info(this->input, nullptr);
        if (result < 0) return fail("Could not read input stream information", result);
        if (this->input_stream->time_base.num <= 0 || this->input_stream->time_base.den <= 0) {
            return fail("Invalid audio stream time base", AVERROR_INVALIDDATA);
        }
        for (unsigned int index = 0; index < this->input->nb_streams; ++index) {
            auto* stream = this->input->streams[index];
            if (stream != this->input_stream) {
                stream->discard = AVDISCARD_ALL;
                av_freep(&stream->codecpar->extradata);
                stream->codecpar->extradata_size = 0;
            }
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

    int open_encoder() {
        avcodec_free_context(&this->encoder);
        const auto* codec = avcodec_find_encoder_by_name("libopus");
        if (codec == nullptr) return fail("The audio encoder is not available", AVERROR_ENCODER_NOT_FOUND);
        this->encoder = avcodec_alloc_context3(codec);
        if (this->encoder == nullptr) return fail("Unable to allocate the audio encoder", AVERROR(ENOMEM));
        this->encoder->codec_type = AVMEDIA_TYPE_AUDIO;
        this->encoder->codec_id = AV_CODEC_ID_OPUS;
        this->encoder->sample_rate = sample_rate;
        this->encoder->sample_fmt = AV_SAMPLE_FMT_FLT;
        this->encoder->bit_rate = opus_bit_rate;
        this->encoder->compression_level = opus_compression_level;
        av_channel_layout_default(&this->encoder->ch_layout, output_channels);
        this->encoder->time_base = AVRational{1, sample_rate};
        this->encoder->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
        const int result = avcodec_open2(this->encoder, codec, nullptr);
        return result < 0 ? fail("Could not open audio encoder", result) : 0;
    }

    int open_output(bool emit_header) {
        close_output();
        int result = avformat_alloc_output_context2(&this->output, nullptr, "webm", nullptr);
        if (result < 0 || this->output == nullptr) {
            return fail("Could not create audio output", result < 0 ? result : AVERROR(ENOMEM));
        }
        auto* output_stream = avformat_new_stream(this->output, nullptr);
        if (output_stream == nullptr) {
            close_output();
            return fail("Unable to allocate audio output stream", AVERROR(ENOMEM));
        }
        result = avcodec_parameters_from_context(output_stream->codecpar, this->encoder);
        if (result < 0) {
            close_output();
            return fail("Could not configure audio output", result);
        }
        output_stream->time_base = this->encoder->time_base;

        if (const int io_status = attach_custom_output(this->output, this->output_sink); io_status < 0) {
            close_output();
            return io_status;
        }

        const double clamped_seconds = std::isfinite(this->total_seconds) && this->total_seconds > 0
                                           ? std::min(this->total_seconds, maximum_duration_seconds)
                                           : 1.0;
        this->output->duration =
            std::max<int64_t>(1, static_cast<int64_t>(std::llround(clamped_seconds * AV_TIME_BASE)));

        AVDictionary* options = nullptr;
        av_dict_set(&options, "cluster_time_limit", cluster_time_limit_ms, 0);
        this->output_sink.emit = emit_header;
        result = avformat_write_header(this->output, &options);
        av_dict_free(&options);
        if (result < 0) {
            this->output_sink.emit = true;
            close_output();
            return fail("Could not write audio output header", result);
        }
        avio_flush(this->output->pb);
        this->output_sink.emit = true;
        this->last_written_dts_ms = AV_NOPTS_VALUE;
        if (this->output->pb->error < 0) {
            const int error = this->output->pb->error;
            close_output();
            return fail("Could not deliver audio header", error);
        }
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

    int read_first_audio_packet() {
        if (is_mpegts_format(this->input)) {
            // MPEG-TS/M2TS streams carry arbitrary non-zero PCR/PTS offsets (e.g. 1.4s, 600s on Blu-ray).
            // Normalize against the container start_time so audio aligns with the remuxed fMP4 video timeline.
            if (this->input->start_time != AV_NOPTS_VALUE) {
                this->origin_samples = av_rescale_q(this->input->start_time, AV_TIME_BASE_Q, this->encoder->time_base);
            } else if (this->input_stream->start_time != AV_NOPTS_VALUE) {
                this->origin_samples = av_rescale_q(this->input_stream->start_time, this->input_stream->time_base,
                                                    this->encoder->time_base);
            }
            if (this->origin_samples == AV_NOPTS_VALUE) return fail("Invalid audio timeline", AVERROR_INVALIDDATA);
        } else if (this->input->start_time != AV_NOPTS_VALUE &&
                   !std::any_of(this->input->streams, this->input->streams + this->input->nb_streams,
                                is_playback_video)) {
            const int64_t start_samples =
                av_rescale_q(this->input->start_time, AV_TIME_BASE_Q, this->encoder->time_base);
            if (start_samples == AV_NOPTS_VALUE) return fail("Invalid audio timeline", AVERROR_INVALIDDATA);
            this->origin_samples = std::min<int64_t>(0, start_samples);
        }
        int result;
        while ((result = av_read_frame(this->input, this->packet)) >= 0) {
            if (this->packet->stream_index == this->input_stream->index) {
                this->has_pending_packet = true;
                return 0;
            }
            av_packet_unref(this->packet);
        }
        return fail("Could not read the first audio packet", result);
    }

    void resolve_timeline() {
        this->total_seconds = resolve_stream_duration_seconds(
            this->input, this->input_stream, static_cast<double>(this->origin_samples) / sample_rate);
    }

    int open(int64_t size, uint32_t track_index, uint32_t handle) {
        this->output_sink = StreamOutputSink{handle, true};
        if (open_input(size) < 0 || select_track(track_index) < 0 || open_decoder() < 0 || open_encoder() < 0) {
            return -1;
        }
        if (allocate_buffers() < 0 || read_first_audio_packet() < 0) return -1;
        resolve_timeline();
        return open_output(true);
    }

    int drain_encoder() {
        int result;
        while ((result = avcodec_receive_packet(this->encoder, this->encoded_packet)) >= 0) {
            const AVRational src_tb = this->encoder->time_base;
            const AVRational dst_tb = this->output->streams[0]->time_base;
            // Round down so libopus's -312 sample (-6.5ms) preroll maps to -7ms; matroskaenc adds its
            // +7ms CodecDelay offset so every 20ms Opus frame lands cleanly on 0, 20, 40... ms without overlap.
            if (this->encoded_packet->pts != AV_NOPTS_VALUE) {
                this->encoded_packet->pts = av_rescale_q_rnd(this->encoded_packet->pts, src_tb, dst_tb, AV_ROUND_DOWN);
            }
            if (this->encoded_packet->dts != AV_NOPTS_VALUE) {
                this->encoded_packet->dts = av_rescale_q_rnd(this->encoded_packet->dts, src_tb, dst_tb, AV_ROUND_DOWN);
            }
            if (this->encoded_packet->duration > 0) {
                this->encoded_packet->duration = av_rescale_q(this->encoded_packet->duration, src_tb, dst_tb);
            }
            this->encoded_packet->stream_index = 0;
            if (this->encoded_packet->dts != AV_NOPTS_VALUE && this->encoded_packet->pts != AV_NOPTS_VALUE &&
                this->encoded_packet->pts < this->encoded_packet->dts) {
                this->encoded_packet->dts = this->encoded_packet->pts;
            }
            if (this->last_written_dts_ms != AV_NOPTS_VALUE && this->encoded_packet->dts != AV_NOPTS_VALUE &&
                this->encoded_packet->dts <= this->last_written_dts_ms) {
                this->encoded_packet->dts = this->last_written_dts_ms + 1;
                if (this->encoded_packet->pts != AV_NOPTS_VALUE &&
                    this->encoded_packet->pts < this->encoded_packet->dts) {
                    this->encoded_packet->pts = this->encoded_packet->dts;
                }
            }
            if (this->encoded_packet->dts != AV_NOPTS_VALUE) this->last_written_dts_ms = this->encoded_packet->dts;

            const int64_t pkt_pts = this->encoded_packet->pts != AV_NOPTS_VALUE ? this->encoded_packet->pts
                                                                                : this->encoded_packet->dts;
            const int64_t pkt_dur = this->encoded_packet->duration > 0 ? this->encoded_packet->duration : 1;
            if (pkt_pts != AV_NOPTS_VALUE) {
                this->chunk_min_pts_ms =
                    this->chunk_min_pts_ms == AV_NOPTS_VALUE ? pkt_pts : std::min(this->chunk_min_pts_ms, pkt_pts);
                this->chunk_max_end_ms = this->chunk_max_end_ms == AV_NOPTS_VALUE
                                             ? (pkt_pts + pkt_dur)
                                             : std::max(this->chunk_max_end_ms, pkt_pts + pkt_dur);
            }

            result = av_write_frame(this->output, this->encoded_packet);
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
            this->encoded->pts = this->next_pts_samples;
            this->next_pts_samples += samples;
            result = avcodec_send_frame(this->encoder, this->encoded);
            if (result < 0) return result;
            result = drain_encoder();
            if (result < 0) return result;
        }
        return 0;
    }

    int append_samples(AVFrame* frame, int offset, int count) {
        if (this->written_samples >= this->max_written_samples) return 0;
        count = static_cast<int>(std::min<int64_t>(count, this->max_written_samples - this->written_samples));
        if (count <= 0) return 0;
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
        if (samples > maximum_silence_samples - this->silence_samples) return AVERROR_INVALIDDATA;
        while (samples > 0) {
            if (this->written_samples >= this->max_written_samples) return 0;
            const int count = static_cast<int>(std::min<int64_t>(samples, this->encoder->frame_size));
            int result = prepare_frame(this->encoded, this->encoder, count);
            if (result < 0) return result;
            result = av_samples_set_silence(this->encoded->extended_data, 0, count,
                                            this->encoder->ch_layout.nb_channels, this->encoder->sample_fmt);
            if (result < 0) return result;
            const int64_t before = this->written_samples;
            result = append_samples(this->encoded, 0, count);
            this->silence_samples += this->written_samples - before;
            if (result < 0) return result;
            samples -= count;
        }
        return 0;
    }

    int append_converted(int samples, int64_t target_samples) {
        const int64_t input_tick = av_rescale_q(1, this->input_stream->time_base, this->encoder->time_base);
        // Preserve small leading A/V offsets before sample 0 (where padding silence cannot pop),
        // then allow normal container timestamp rounding and Matroska lacing drift mid-stream without hard-splicing.
        const int64_t tolerance = std::max<int64_t>(
            this->source_position_known ? discontinuity_tolerance_samples : initial_alignment_tolerance_samples,
            input_tick);
        if (this->source_position_known) {
            int64_t delta;
            if (__builtin_sub_overflow(target_samples, this->source_position_samples, &delta)) {
                return AVERROR_INVALIDDATA;
            }
            if (delta >= -tolerance && delta <= tolerance) target_samples = this->source_position_samples;
        }
        int64_t difference;
        if (__builtin_add_overflow(target_samples, static_cast<int64_t>(samples), &this->source_position_samples) ||
            __builtin_sub_overflow(target_samples, this->written_samples, &difference)) {
            return AVERROR_INVALIDDATA;
        }
        this->source_position_known = true;

        // Trim samples preceding trim_before_samples (or already written samples if reordered earlier).
        // Because written_samples >= trim_before_samples, -difference covers both without unchecked subtraction.
        if (target_samples < this->trim_before_samples) {
            if (difference <= -static_cast<int64_t>(samples)) {
                this->trimmed_samples += samples;
                return 0;
            }
            const int skip = static_cast<int>(-difference);
            this->trimmed_samples += skip;
            return append_samples(this->converted, skip, samples - skip);
        }

        if (difference > tolerance) {
            const int result = append_silence(difference);
            if (result < 0) return result;
        }
        int skip = 0;
        if (difference < -tolerance) {
            skip = difference <= -static_cast<int64_t>(samples) ? samples : static_cast<int>(-difference);
        }
        this->trimmed_samples += skip;
        return append_samples(this->converted, skip, samples - skip);
    }

    int drain_resampler() {
        if (this->resampler == nullptr) return 0;
        while (true) {
            const int capacity = static_cast<int>(swr_get_delay(this->resampler, sample_rate));
            if (capacity <= 0) return 0;
            int result = prepare_frame(this->converted, this->encoder, capacity);
            if (result < 0) return result;
            const int samples = swr_convert(this->resampler, this->converted->extended_data, capacity, nullptr, 0);
            if (samples <= 0) return samples;
            result = append_converted(samples,
                                      this->source_position_known ? this->source_position_samples : this->written_samples);
            if (result < 0) return result;
        }
    }

    int configure_resampler() {
        if (this->resampler != nullptr && this->resampler_sample_rate == this->decoded->sample_rate &&
            this->resampler_format == this->decoded->format &&
            av_channel_layout_compare(&this->resampler_layout, &this->decoded->ch_layout) == 0) {
            return 0;
        }
        int result = drain_resampler();
        if (result < 0) return result;
        swr_free(&this->resampler);
        av_channel_layout_uninit(&this->resampler_layout);
        result = av_channel_layout_copy(&this->resampler_layout, &this->decoded->ch_layout);
        if (result < 0) return result;
        this->resampler_format = static_cast<AVSampleFormat>(this->decoded->format);
        this->resampler_sample_rate = this->decoded->sample_rate;
        char layout_name[64] = {};
        av_channel_layout_describe(&this->resampler_layout, layout_name, sizeof(layout_name));
        char message[256] = {};
        std::snprintf(message, sizeof(message), "Decoded audio format: sample_rate=%d channels=%s format=%s",
                      this->resampler_sample_rate, layout_name, av_get_sample_fmt_name(this->resampler_format));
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
                                                             this->encoder->sample_rate, this->resampler_sample_rate,
                                                             AV_ROUND_UP));
        result = prepare_frame(this->converted, this->encoder, capacity);
        if (result < 0) return result;
        const int samples = swr_convert(this->resampler, this->converted->extended_data, capacity,
                                        const_cast<const uint8_t**>(this->decoded->extended_data),
                                        this->decoded->nb_samples);
        if (samples <= 0) return samples;

        int64_t target_samples = this->source_position_known ? this->source_position_samples : this->written_samples;
        if (this->decoded->best_effort_timestamp != AV_NOPTS_VALUE) {
            const int64_t timestamp =
                av_rescale_q(this->decoded->best_effort_timestamp, this->input_stream->time_base, this->encoder->time_base);
            const int64_t delay_samples =
                av_rescale_q(delay, AVRational{1, this->resampler_sample_rate}, this->encoder->time_base);
            if (timestamp == AV_NOPTS_VALUE || delay_samples == AV_NOPTS_VALUE ||
                __builtin_sub_overflow(timestamp, this->origin_samples, &target_samples) ||
                __builtin_sub_overflow(target_samples, delay_samples, &target_samples)) {
                return AVERROR_INVALIDDATA;
            }
        }
        return append_converted(samples, target_samples);
    }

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

    int flush_eof() {
        int result = avcodec_send_packet(this->decoder, nullptr);
        if (result < 0 && result != AVERROR_EOF) return result;
        result = receive_frames();
        if (result < 0) return result;
        result = drain_resampler();
        if (result < 0) return result;
        result = encode_pending(true);
        if (result < 0) return result;
        result = avcodec_send_frame(this->encoder, nullptr);
        if (result < 0 && result != AVERROR_EOF) return result;
        return drain_encoder();
    }

    int seek_demuxer(double preroll_seconds, const char* error_message) {
        const int64_t preroll_base = static_cast<int64_t>(std::llround(preroll_seconds * sample_rate));
        int64_t preroll_samples = 0;
        if (__builtin_add_overflow(preroll_base, this->origin_samples, &preroll_samples)) {
            return fail(error_message, AVERROR_INVALIDDATA);
        }
        const int64_t stream_ts =
            av_rescale_q(preroll_samples, AVRational{1, sample_rate}, this->input_stream->time_base);
        if (stream_ts == AV_NOPTS_VALUE) return fail(error_message, AVERROR_INVALIDDATA);

        if (this->has_pending_packet) {
            av_packet_unref(this->packet);
            this->has_pending_packet = false;
        }
        int result = AVERROR(ENOSYS);
        if (is_mpegts_format(this->input) && preroll_seconds <= start_of_stream_epsilon_seconds) {
            // Rewind directly to byte 0 so DTS-based MPEG-TS binary search neither scans EOF nor skips
            // initial packets whose DTS precedes container start_time.
            result = av_seek_frame(this->input, this->input_stream->index, 0, AVSEEK_FLAG_BYTE);
        }
        const bool is_matroska = this->input->iformat != nullptr && this->input->iformat->name != nullptr &&
                                 av_match_name("matroska", this->input->iformat->name) != 0;
        if (result < 0 && is_matroska) {
            // Matroska Cues typically only index the video track; seeking on that stream avoids scanning clusters linearly.
            for (unsigned index = 0; index < this->input->nb_streams; ++index) {
                AVStream* candidate = this->input->streams[index];
                if (!is_playback_video(candidate)) continue;
                const int64_t video_ts = av_rescale_q(preroll_samples, AVRational{1, sample_rate}, candidate->time_base);
                if (video_ts == AV_NOPTS_VALUE) continue;
                result = av_seek_frame(this->input, static_cast<int>(index), video_ts, AVSEEK_FLAG_BACKWARD);
                if (result >= 0) break;
            }
        }
        if (result < 0) result = av_seek_frame(this->input, this->input_stream->index, stream_ts, AVSEEK_FLAG_BACKWARD);
        if (result < 0) {
            const int64_t fallback_us = av_rescale_q(preroll_samples, AVRational{1, sample_rate}, AV_TIME_BASE_Q);
            if (fallback_us != AV_NOPTS_VALUE) result = av_seek_frame(this->input, -1, fallback_us, AVSEEK_FLAG_BACKWARD);
        }
        if (result < 0) {
            // Final fallback for unindexed streams: rewind to start and trim forward.
            result = av_seek_frame(this->input, -1, 0, AVSEEK_FLAG_BACKWARD);
            if (result < 0) return fail(error_message, result);
        }
        return 0;
    }

    int seek(double target_seconds) {
        if (!valid_timestamp_seconds(target_seconds)) return fail("Invalid audio seek target", AVERROR(EINVAL));
        const double clamped = this->total_seconds > 0 ? std::min(target_seconds, this->total_seconds) : target_seconds;
        const int64_t target_sample = static_cast<int64_t>(std::llround(clamped * sample_rate));
        const double preroll = std::max(0.0, clamped - seek_preroll_seconds);
        int result = seek_demuxer(preroll, "Could not seek audio stream");
        if (result < 0) return result;

        avcodec_flush_buffers(this->decoder);
        swr_free(&this->resampler);
        av_channel_layout_uninit(&this->resampler_layout);
        this->resampler_format = AV_SAMPLE_FMT_NONE;
        this->resampler_sample_rate = 0;
        av_audio_fifo_reset(this->fifo);

        result = open_encoder();
        if (result < 0) return result;
        // Recreate output muxer suppressing the duplicate init header so mux.c accepts non-monotonic seeks.
        result = open_output(false);
        if (result < 0) return result;

        this->written_samples = target_sample;
        this->next_pts_samples = target_sample;
        this->trim_before_samples = target_sample;
        this->source_position_samples = target_sample;
        this->source_position_known = false;
        this->eof = false;
        return 0;
    }

    int read_chunk(double& out_start, double& out_end, bool& out_eof) {
        if (this->output == nullptr || this->output->pb == nullptr) {
            return fail("Audio stream output is not open", AVERROR(EINVAL));
        }
        const int64_t chunk_start = this->next_pts_samples;
        out_start = static_cast<double>(chunk_start) / sample_rate;
        this->chunk_min_pts_ms = AV_NOPTS_VALUE;
        this->chunk_max_end_ms = AV_NOPTS_VALUE;
        if (this->eof) {
            out_end = out_start;
            out_eof = true;
            return 0;
        }

        while (this->next_pts_samples - chunk_start < chunk_target_samples) {
            int read_result = 0;
            if (this->has_pending_packet) this->has_pending_packet = false;
            else read_result = av_read_frame(this->input, this->packet);
            if (read_result == AVERROR_EOF) {
                const int fin = flush_eof();
                if (fin < 0) return fail("Could not finish audio stream", fin);
                if (this->decoder_errors > 0 && this->written_samples == 0) {
                    return fail("The audio stream contains no decodable audio", AVERROR_INVALIDDATA);
                }
                this->eof = true;
                break;
            }
            if (read_result < 0) return fail("Could not read audio packets", read_result);

            int result = 0;
            if (this->packet->stream_index == this->input_stream->index) {
                result = avcodec_send_packet(this->decoder, this->packet);
                if (result < 0) result = tolerate_decode_error(result);
                if (result >= 0) result = receive_frames();
            }
            av_packet_unref(this->packet);
            if (result < 0) return fail("Could not transcode audio chunk", result);
        }

        if (this->chunk_min_pts_ms != AV_NOPTS_VALUE || this->eof) {
            const int flush_result =
                this->eof ? av_write_trailer(this->output) : av_write_frame(this->output, nullptr);
            if (flush_result < 0) return fail("Could not flush audio fragment", flush_result);
            avio_flush(this->output->pb);
            if (this->output->pb->error < 0) return fail("Could not deliver audio fragment", this->output->pb->error);
            if (this->chunk_min_pts_ms != AV_NOPTS_VALUE) {
                const double tb = av_q2d(this->output->streams[0]->time_base);
                out_start = std::max(0.0, this->chunk_min_pts_ms * tb);
                out_end = this->eof ? std::max(out_start, static_cast<double>(this->written_samples) / sample_rate)
                                    : std::max(out_start, this->chunk_max_end_ms * tb);
            } else {
                out_end = this->eof ? std::max(out_start, static_cast<double>(this->written_samples) / sample_rate)
                                    : out_start;
            }
        } else {
            out_end = out_start;
        }

        out_eof = this->eof;
        return 0;
    }
};

inline SessionTable<AudioStreamSession>& audio_stream_sessions() {
    static SessionTable<AudioStreamSession> sessions;
    return sessions;
}

inline const char* audio_stream_open(double input_size, uint32_t track_index) noexcept {
    if (!valid_input_size(input_size)) {
        fail("Invalid audio stream arguments", AVERROR(EINVAL));
        return nullptr;
    }
    last_error.clear();
    auto& table = audio_stream_sessions();
    const uint32_t handle = table.allocate_handle();
    auto session = std::make_unique<AudioStreamSession>();
    if (session->open(static_cast<int64_t>(input_size), track_index, handle) < 0) return nullptr;
    const double duration = session->total_seconds;
    table.insert(handle, std::move(session));
    return format_stream_open_json(handle, duration);
}

inline const char* audio_stream_read(uint32_t handle) noexcept {
    last_error.clear();
    auto* session = audio_stream_sessions().find(handle);
    if (session == nullptr) {
        fail("Unknown audio stream handle", AVERROR(EINVAL));
        return nullptr;
    }
    double start = 0, end = 0;
    bool eof = false;
    if (session->read_chunk(start, end, eof) < 0) return nullptr;
    return format_stream_chunk_json(start, end, eof);
}

inline int audio_stream_seek(uint32_t handle, double target_seconds) noexcept {
    last_error.clear();
    auto* session = audio_stream_sessions().find(handle);
    if (session == nullptr) return fail("Unknown audio stream handle", AVERROR(EINVAL));
    return session->seek(target_seconds);
}

inline void audio_stream_close(uint32_t handle) noexcept { audio_stream_sessions().erase(handle); }

/**
 * Extracts and encodes a standalone [start_seconds, end_seconds] WebM/Opus clip in a stack-local
 * AudioStreamSession, leaving any active playback stream handle untouched. Shifts `origin_samples`
 * by `start_sample` so the clip starts at output 0s and stops cleanly at `clip_samples`.
 */
inline double clip_audio(double input_size, uint32_t track_index, double start_seconds, double end_seconds) noexcept {
    if (!valid_input_size(input_size) || !valid_timestamp_seconds(start_seconds) ||
        !valid_timestamp_seconds(end_seconds) || end_seconds <= start_seconds) {
        return fail("Invalid audio clip arguments", AVERROR(EINVAL));
    }
    last_error.clear();

    AudioStreamSession session;
    session.output_sink = StreamOutputSink{0, true};
    if (session.open_input(static_cast<int64_t>(input_size)) < 0 || session.select_track(track_index) < 0 ||
        session.open_decoder() < 0 || session.open_encoder() < 0 || session.allocate_buffers() < 0 ||
        session.read_first_audio_packet() < 0) {
        return -1;
    }

    const int64_t start_sample = static_cast<int64_t>(std::llround(start_seconds * AudioStreamSession::sample_rate));
    const int64_t end_sample = static_cast<int64_t>(std::llround(end_seconds * AudioStreamSession::sample_rate));
    int64_t clip_samples = 0;
    if (__builtin_sub_overflow(end_sample, start_sample, &clip_samples) || clip_samples <= 0) {
        return fail("Invalid audio clip duration", AVERROR(EINVAL));
    }

    // Seek to preroll before start_seconds if not near the start of the file.
    if (start_seconds > AudioStreamSession::seek_preroll_seconds) {
        const double preroll = std::max(0.0, start_seconds - AudioStreamSession::seek_preroll_seconds);
        if (session.seek_demuxer(preroll, "Could not seek audio for clipping") < 0) return -1;
        avcodec_flush_buffers(session.decoder);
    }

    // Shift origin by start_sample so decoded frames at start_seconds map to output sample 0.
    if (__builtin_add_overflow(session.origin_samples, start_sample, &session.origin_samples)) {
        return fail("Invalid audio clip timeline", AVERROR_INVALIDDATA);
    }
    session.max_written_samples = clip_samples;
    session.total_seconds = end_seconds - start_seconds;
    if (session.open_output(true) < 0) return -1;

    while (session.written_samples < clip_samples) {
        int read_result = 0;
        if (session.has_pending_packet) session.has_pending_packet = false;
        else read_result = av_read_frame(session.input, session.packet);
        if (read_result == AVERROR_EOF) break;
        if (read_result < 0) return fail("Could not read audio packets", read_result);

        int result = 0;
        if (session.packet->stream_index == session.input_stream->index) {
            result = avcodec_send_packet(session.decoder, session.packet);
            if (result < 0) result = session.tolerate_decode_error(result);
            if (result >= 0) result = session.receive_frames();
        }
        av_packet_unref(session.packet);
        if (result < 0) return fail("Could not clip audio", result);
    }

    if (session.written_samples < clip_samples) {
        const int fin = session.flush_eof();
        if (fin < 0) return fail("Could not finish audio clip", fin);
    } else {
        int result = session.encode_pending(true);
        if (result < 0) return fail("Could not encode audio clip tail", result);
        result = avcodec_send_frame(session.encoder, nullptr);
        if (result < 0 && result != AVERROR_EOF) return fail("Could not flush audio clip encoder", result);
        result = session.drain_encoder();
        if (result < 0) return fail("Could not drain audio clip encoder", result);
    }

    const int trailer = av_write_trailer(session.output);
    if (trailer < 0) return fail("Could not finalize audio clip", trailer);
    avio_flush(session.output->pb);
    if (session.output->pb->error < 0) return fail("Could not deliver audio clip", session.output->pb->error);
    if (session.next_pts_samples == 0) return fail("The audio clip contains no decodable audio", AVERROR_INVALIDDATA);
    return static_cast<double>(session.next_pts_samples) / AudioStreamSession::sample_rate;
}

} // namespace asb::detail

#endif
