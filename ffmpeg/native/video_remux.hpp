#ifndef ASB_VIDEO_REMUX_HPP
#define ASB_VIDEO_REMUX_HPP

#include "media_helpers.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <vector>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/avutil.h>
}

namespace asb::detail {

/**
 * Stateful, seekable, copy-only video remuxer (MKV/MP4 -> video-only fMP4).
 *
 * Powers both stateful playback streaming (emitting one GOP per read_gop() call as a moof+mdat
 * fragment with real timeline tfdt, decoupled from audio transcoding) and one-shot screenshot
 * extraction via video_remux_gop() (a stack-local session emitting a zero-based 1-GOP MP4 so
 * the active playback stream handle and cursor stay untouched).
 */
struct VideoRemuxSession {
    static constexpr int hvcc_min_bytes = 23;
    static constexpr uint8_t hvcc_version = 1;
    static constexpr int hvcc_nal_length_size_offset = 21;
    static constexpr int hvcc_num_arrays_offset = 22;
    static constexpr uint8_t hevc_nal_vps = 32;
    static constexpr uint8_t hevc_nal_sps = 33;
    static constexpr uint8_t hevc_nal_pps = 34;
    static constexpr double start_of_stream_epsilon_seconds = 0.001;

    struct OutputOptions {
        bool emit_header;
        bool discont;
    };

    struct PacketBounds {
        double min_pts_seconds = 0;
        double max_end_seconds = 0;
        bool has_bounds = false;
    };

    InputBuffer input_buffer{0};
    StreamOutputSink output_sink{};

    AVFormatContext* input = nullptr;
    AVIOContext* input_io = nullptr;
    AVStream* input_stream = nullptr;
    int video_stream_index = -1;

    AVFormatContext* output = nullptr;
    AVStream* output_stream = nullptr;
    AVPacket* packet = nullptr;
    AVPacket* pending_packet = nullptr;
    bool has_pending_packet = false;

    int64_t origin = 0;
    double total_seconds = 0;
    int64_t last_written_dts = AV_NOPTS_VALUE;
    int64_t default_frame_duration_in = 1;
    int64_t default_frame_duration_out = 1;
    int hevc_nal_length_size = 0;
    bool strip_hevc_hvcc_ps = false;
    bool awaiting_keyframe = true;
    bool eof = false;

    ~VideoRemuxSession() {
        close_output();
        av_packet_free(&this->pending_packet);
        av_packet_free(&this->packet);
        close_custom_input(this->input, this->input_io);
    }

    void close_output() {
        close_custom_output(this->output);
        this->output_stream = nullptr;
    }

    int open_input(int64_t size, uint32_t track_index) {
        if (const int status = open_custom_input(this->input_buffer, size, this->input_io, this->input); status < 0) {
            return status;
        }
        if (const int status = avformat_find_stream_info(this->input, nullptr); status < 0) {
            return fail("Unable to inspect video streams", status);
        }

        uint32_t seen_video = 0;
        for (unsigned index = 0; index < this->input->nb_streams; ++index) {
            AVStream* stream = this->input->streams[index];
            if (!is_playback_video(stream)) continue;
            if (seen_video == track_index) {
                this->input_stream = stream;
                this->video_stream_index = static_cast<int>(index);
                break;
            }
            ++seen_video;
        }
        if (this->input_stream == nullptr) return fail("Selected video track does not exist", AVERROR_STREAM_NOT_FOUND);
        if (this->input_stream->time_base.num <= 0 || this->input_stream->time_base.den <= 0) {
            return fail("Video track has an invalid time base", AVERROR_INVALIDDATA);
        }

        for (unsigned index = 0; index < this->input->nb_streams; ++index) {
            if (static_cast<int>(index) != this->video_stream_index) {
                AVStream* discarded = this->input->streams[index];
                discarded->discard = AVDISCARD_ALL;
                av_freep(&discarded->codecpar->extradata);
                discarded->codecpar->extradata_size = 0;
            }
        }

        // MKV/MP4 timelines are zero-based (matching audio_stream.hpp and subtitles.hpp).
        this->origin = 0;
        this->total_seconds = resolve_stream_duration_seconds(this->input, this->input_stream, 0.0);

        AVRational fps = this->input_stream->avg_frame_rate;
        if (fps.num <= 0 || fps.den <= 0) fps = this->input_stream->r_frame_rate;
        const AVRational frame_period = fps.num > 0 && fps.den > 0 ? av_inv_q(fps) : AVRational{1, 30};
        this->default_frame_duration_in =
            std::max<int64_t>(1, av_rescale_q(1, frame_period, this->input_stream->time_base));

        this->packet = av_packet_alloc();
        this->pending_packet = av_packet_alloc();
        if (this->packet == nullptr || this->pending_packet == nullptr) {
            return fail("Unable to allocate FFmpeg video packet", AVERROR(ENOMEM));
        }
        return 0;
    }

    int open_output(OutputOptions options) {
        close_output();
        auto fail_output = [this](const char* message, int code) {
            this->output_sink.emit = true;
            close_output();
            return fail(message, code);
        };
        if (const int status = avformat_alloc_output_context2(&this->output, nullptr, "mp4", nullptr); status < 0) {
            return fail_output("Unable to allocate fMP4 video muxer", status);
        }
        if (const int status = attach_custom_output(this->output, this->output_sink); status < 0) {
            close_output();
            return status;
        }

        AVStream* out_stream = avformat_new_stream(this->output, nullptr);
        if (out_stream == nullptr) return fail_output("Unable to create fMP4 video stream", AVERROR(ENOMEM));
        if (const int status = avcodec_parameters_copy(out_stream->codecpar, this->input_stream->codecpar);
            status < 0) {
            return fail_output("Unable to copy video codec parameters", status);
        }

        // Safari / ManagedMediaSource requires hvc1 (parameter sets in moov/hvcC only, not in-band).
        this->strip_hevc_hvcc_ps = false;
        this->hevc_nal_length_size = 0;
        if (out_stream->codecpar->codec_id == AV_CODEC_ID_HEVC) {
            out_stream->codecpar->codec_tag = MKTAG('h', 'v', 'c', '1');
            const uint8_t* extra = this->input_stream->codecpar->extradata;
            const int extra_size = this->input_stream->codecpar->extradata_size;
            if (extra != nullptr && extra_size >= hvcc_min_bytes && extra[0] == hvcc_version &&
                extra[hvcc_num_arrays_offset] > 0) {
                const int len_size = (extra[hvcc_nal_length_size_offset] & 0x03) + 1;
                if (len_size == 1 || len_size == 2 || len_size == 4) {
                    this->strip_hevc_hvcc_ps = true;
                    this->hevc_nal_length_size = len_size;
                }
            }
        } else {
            out_stream->codecpar->codec_tag = 0;
        }
        out_stream->sample_aspect_ratio = this->input_stream->sample_aspect_ratio;
        out_stream->avg_frame_rate = this->input_stream->avg_frame_rate;
        out_stream->time_base = this->input_stream->time_base;
        this->output_stream = out_stream;

        AVDictionary* mux_options = nullptr;
        av_dict_set(&mux_options, "movflags",
                    options.discont ? "empty_moov+default_base_moof+frag_custom+frag_discont"
                                    : "empty_moov+default_base_moof+frag_custom",
                    0);
        av_dict_set(&mux_options, "use_editlist", "0", 0);
        this->output->avoid_negative_ts = AVFMT_AVOID_NEG_TS_DISABLED;

        this->output_sink.emit = options.emit_header;
        const int header_status = avformat_write_header(this->output, &mux_options);
        av_dict_free(&mux_options);
        if (header_status < 0) return fail_output("Unable to write fMP4 video header", header_status);
        avio_flush(this->output->pb);
        this->output_sink.emit = true;
        if (this->output->pb->error < 0) return fail_output("Unable to deliver fMP4 video header", this->output->pb->error);
        if (this->output_stream->time_base.num <= 0 || this->output_stream->time_base.den <= 0) {
            return fail_output("fMP4 video muxer produced an invalid time base", AVERROR_INVALIDDATA);
        }
        this->last_written_dts = AV_NOPTS_VALUE;

        AVRational fps = this->input_stream->avg_frame_rate;
        if (fps.num <= 0 || fps.den <= 0) fps = this->input_stream->r_frame_rate;
        const AVRational frame_period = fps.num > 0 && fps.den > 0 ? av_inv_q(fps) : AVRational{1, 30};
        this->default_frame_duration_out =
            std::max<int64_t>(1, av_rescale_q(1, frame_period, this->output_stream->time_base));
        return 0;
    }

    int open(uint32_t handle, double input_size, uint32_t track_index) {
        this->output_sink.handle = handle;
        if (!valid_input_size(input_size)) return fail("Invalid FFmpeg input size", AVERROR(EINVAL));
        if (const int status = open_input(static_cast<int64_t>(input_size), track_index); status < 0) return status;
        return open_output({.emit_header = true, .discont = true});
    }

    int next_video_packet(AVPacket* out) {
        if (this->has_pending_packet) {
            av_packet_move_ref(out, this->pending_packet);
            this->has_pending_packet = false;
            return 0;
        }
        while (true) {
            const int status = av_read_frame(this->input, out);
            if (status < 0) return status;
            if (out->stream_index == this->video_stream_index) return 0;
            av_packet_unref(out);
        }
    }

    static uint32_t read_be_length(const uint8_t* bytes, int length_size) {
        uint32_t value = 0;
        for (int index = 0; index < length_size; ++index) value = (value << 8) | bytes[index];
        return value;
    }

    static bool is_hevc_parameter_set(uint8_t nal_header_first_byte) {
        const uint8_t nal_type = (nal_header_first_byte >> 1) & 0x3f;
        return nal_type == hevc_nal_vps || nal_type == hevc_nal_sps || nal_type == hevc_nal_pps;
    }

    /**
     * Strips in-band VPS/SPS/PPS NALUs from length-prefixed HVCC packets (e.g. `hev1` MP4s with
     * repeated headers) so the remuxed `hvc1` bitstream conforms to Safari/ManagedMediaSource rules.
     */
    static int strip_hvcc_parameter_sets(AVPacket* pkt, int length_size, bool& empty_out) {
        empty_out = false;
        if (pkt->data == nullptr || pkt->size <= length_size) return 0;

        bool has_ps = false;
        size_t kept_bytes = 0;
        size_t offset = 0;
        const size_t total = static_cast<size_t>(pkt->size);
        const size_t header_len = static_cast<size_t>(length_size);
        while (offset < total) {
            if (header_len > total - offset) return 0;
            const uint32_t nal_len = read_be_length(pkt->data + offset, length_size);
            if (nal_len < 2 || nal_len > total - offset - header_len) return 0;
            const size_t unit_len = header_len + nal_len;
            if (is_hevc_parameter_set(pkt->data[offset + length_size])) has_ps = true;
            else kept_bytes += unit_len;
            offset += unit_len;
        }
        if (!has_ps) return 0;
        if (kept_bytes == 0) {
            empty_out = true;
            return 0;
        }

        AVBufferRef* buffer = av_buffer_alloc(kept_bytes + AV_INPUT_BUFFER_PADDING_SIZE);
        if (buffer == nullptr) return AVERROR(ENOMEM);
        std::memset(buffer->data + kept_bytes, 0, AV_INPUT_BUFFER_PADDING_SIZE);

        size_t write_offset = 0;
        offset = 0;
        while (offset < total) {
            const uint32_t nal_len = read_be_length(pkt->data + offset, length_size);
            const size_t unit_len = header_len + nal_len;
            if (!is_hevc_parameter_set(pkt->data[offset + length_size])) {
                std::memcpy(buffer->data + write_offset, pkt->data + offset, unit_len);
                write_offset += unit_len;
            }
            offset += unit_len;
        }

        av_buffer_unref(&pkt->buf);
        pkt->buf = buffer;
        pkt->data = buffer->data;
        pkt->size = static_cast<int>(kept_bytes);
        return 0;
    }

    int write_remuxed_packet(AVPacket* pkt, int64_t pts_shift_in_tb, PacketBounds* bounds = nullptr,
                             int64_t next_dts_in_tb = AV_NOPTS_VALUE, bool* wrote_out = nullptr) {
        if (wrote_out != nullptr) *wrote_out = false;
        if (this->strip_hevc_hvcc_ps) {
            bool empty_packet = false;
            const int strip_status = strip_hvcc_parameter_sets(pkt, this->hevc_nal_length_size, empty_packet);
            if (strip_status < 0) return fail("Unable to normalize HEVC packet for hvc1", strip_status);
            if (empty_packet) return 0;
        }

        const AVRational in_tb = this->input_stream->time_base;
        const AVRational out_tb = this->output_stream->time_base;
        int64_t out_pts = 0;
        int64_t out_dts = 0;

        int64_t pts = pkt->pts;
        int64_t dts = pkt->dts;
        if (pts == AV_NOPTS_VALUE && dts != AV_NOPTS_VALUE) pts = dts;
        if (dts == AV_NOPTS_VALUE && pts != AV_NOPTS_VALUE) dts = pts;
        if (pts == AV_NOPTS_VALUE) {
            // Synthesize timestamps directly in out_tb so we never rescale last_written_dts twice.
            out_dts = this->last_written_dts == AV_NOPTS_VALUE
                          ? 0
                          : this->last_written_dts + this->default_frame_duration_out;
            out_pts = out_dts;
        } else {
            out_pts = av_rescale_q(pts - pts_shift_in_tb, in_tb, out_tb);
            out_dts = av_rescale_q(dts - pts_shift_in_tb, in_tb, out_tb);
        }

        int64_t out_dur =
            pkt->duration > 0 ? av_rescale_q(pkt->duration, in_tb, out_tb) : this->default_frame_duration_out;

        // Clamp negative DTS from MP4 edit-list B-frame preroll so unsigned tfdt baseMediaDecodeTime never wraps.
        if (out_dts < 0) out_dts = 0;
        if (this->last_written_dts != AV_NOPTS_VALUE && out_dts <= this->last_written_dts) {
            out_dts = this->last_written_dts + 1;
        }
        if (out_pts < out_dts) out_pts = out_dts;
        if (next_dts_in_tb != AV_NOPTS_VALUE) {
            // Cap the GOP's trailing sample duration so 1ms MKV timestamp rounding never overlaps the next GOP's DTS.
            const int64_t next_out_dts = av_rescale_q(next_dts_in_tb - pts_shift_in_tb, in_tb, out_tb);
            if (next_out_dts > out_dts) out_dur = std::min(out_dur, next_out_dts - out_dts);
        }
        this->last_written_dts = out_dts;

        if (bounds != nullptr) {
            const double pts_seconds = out_pts * av_q2d(out_tb);
            const double end_seconds = (out_pts + std::max<int64_t>(1, out_dur)) * av_q2d(out_tb);
            if (!bounds->has_bounds) {
                bounds->min_pts_seconds = pts_seconds;
                bounds->max_end_seconds = end_seconds;
                bounds->has_bounds = true;
            } else {
                bounds->min_pts_seconds = std::min(bounds->min_pts_seconds, pts_seconds);
                bounds->max_end_seconds = std::max(bounds->max_end_seconds, end_seconds);
            }
        }

        pkt->pts = out_pts;
        pkt->dts = out_dts;
        pkt->duration = out_dur;
        pkt->stream_index = 0;
        pkt->pos = -1;

        const int status = av_write_frame(this->output, pkt);
        if (status < 0) return fail("Unable to mux fMP4 video packet", status);
        if (wrote_out != nullptr) *wrote_out = true;
        return 0;
    }

    int read_gop(double& start_out, double& end_out) {
        start_out = 0;
        end_out = 0;
        if (this->output == nullptr) return fail("Video remux output is not open", AVERROR(EINVAL));
        if (this->eof) return 0;

        PacketBounds bounds{};
        PacketPtr queued(av_packet_alloc());
        if (!queued) return fail("Unable to allocate video lookahead packet", AVERROR(ENOMEM));
        bool has_queued = false;

        int loop_status = 0;
        while (true) {
            const int status = next_video_packet(this->packet);
            if (status == AVERROR_EOF) {
                this->eof = true;
                if (has_queued) {
                    loop_status = write_remuxed_packet(queued.get(), this->origin, &bounds);
                    av_packet_unref(queued.get());
                    has_queued = false;
                }
                break;
            }
            if (status < 0) {
                loop_status = fail("Unable to read video packet", status);
                break;
            }

            const bool is_key = (this->packet->flags & AV_PKT_FLAG_KEY) != 0;
            if (this->awaiting_keyframe) {
                if (!is_key) {
                    av_packet_unref(this->packet);
                    continue;
                }
                this->awaiting_keyframe = false;
            } else if (has_queued && is_key) {
                const int64_t next_dts = this->packet->dts != AV_NOPTS_VALUE ? this->packet->dts : this->packet->pts;
                av_packet_move_ref(this->pending_packet, this->packet);
                this->has_pending_packet = true;
                loop_status = write_remuxed_packet(queued.get(), this->origin, &bounds, next_dts);
                av_packet_unref(queued.get());
                has_queued = false;
                break;
            }

            if (has_queued) {
                loop_status = write_remuxed_packet(queued.get(), this->origin, &bounds);
                av_packet_unref(queued.get());
                has_queued = false;
                if (loop_status < 0) {
                    av_packet_unref(this->packet);
                    break;
                }
            }
            av_packet_move_ref(queued.get(), this->packet);
            has_queued = true;
        }
        if (loop_status < 0) return loop_status;

        if (bounds.has_bounds) {
            const int flush_status = av_write_frame(this->output, nullptr);
            if (flush_status < 0) return fail("Unable to flush fMP4 video fragment", flush_status);
            avio_flush(this->output->pb);
            if (this->output->pb->error < 0) {
                return fail("Unable to deliver fMP4 video fragment", this->output->pb->error);
            }
            start_out = std::max(0.0, bounds.min_pts_seconds);
            end_out = std::max(start_out, bounds.max_end_seconds);
        }
        return 0;
    }

    int seek_input_to(double target_seconds) {
        if (!valid_timestamp_seconds(target_seconds)) return fail("Invalid video seek timestamp", AVERROR(EINVAL));
        const int64_t target_us = static_cast<int64_t>(std::llround(target_seconds * AV_TIME_BASE));
        const int64_t offset_ts = av_rescale_q(target_us, AV_TIME_BASE_Q, this->input_stream->time_base);
        int64_t target_ts = 0;
        if (offset_ts == AV_NOPTS_VALUE || __builtin_add_overflow(this->origin, offset_ts, &target_ts)) {
            return fail("Video seek timestamp out of range", AVERROR(EINVAL));
        }
        if (const int status = av_seek_frame(this->input, this->video_stream_index, target_ts, AVSEEK_FLAG_BACKWARD);
            status < 0) {
            if (target_seconds > start_of_stream_epsilon_seconds ||
                av_seek_frame(this->input, this->video_stream_index, 0, AVSEEK_FLAG_BYTE) < 0) {
                return fail("Unable to seek video stream", status);
            }
        }
        av_packet_unref(this->pending_packet);
        this->has_pending_packet = false;
        this->eof = false;
        this->awaiting_keyframe = true;
        return 0;
    }

    int seek(double target_seconds) {
        if (const int status = seek_input_to(target_seconds); status < 0) return status;
        return open_output({.emit_header = false, .discont = true});
    }
};

inline SessionTable<VideoRemuxSession>& video_remux_sessions() {
    static SessionTable<VideoRemuxSession> sessions;
    return sessions;
}

inline const char* video_remux_open(double input_size, uint32_t track_index) noexcept {
    last_error.clear();
    auto session = std::make_unique<VideoRemuxSession>();
    auto& table = video_remux_sessions();
    const uint32_t handle = table.allocate_handle();
    if (session->open(handle, input_size, track_index) < 0) return nullptr;

    const double duration = session->total_seconds;
    table.insert(handle, std::move(session));
    return format_stream_open_json(handle, duration);
}

inline const char* video_remux_read(uint32_t handle) noexcept {
    last_error.clear();
    auto* session = video_remux_sessions().find(handle);
    if (session == nullptr) {
        fail("Unknown video remux handle", AVERROR(EINVAL));
        return nullptr;
    }
    double start = 0;
    double end = 0;
    if (session->read_gop(start, end) < 0) return nullptr;
    return format_stream_chunk_json(start, end, session->eof);
}

inline int video_remux_seek(uint32_t handle, double target_seconds) noexcept {
    last_error.clear();
    auto* session = video_remux_sessions().find(handle);
    if (session == nullptr) return fail("Unknown video remux handle", AVERROR(EINVAL));
    return session->seek(target_seconds);
}

inline void video_remux_close(uint32_t handle) noexcept { video_remux_sessions().erase(handle); }

/**
 * Extract a standalone zero-based 1-GOP MP4 covering target_seconds.
 * Returns JSON `{"start": <gopStartSec>, "end": <gopEndSec>}` in source timeline seconds.
 */
inline const char* video_remux_gop(double input_size, uint32_t track_index, double target_seconds) noexcept {
    last_error.clear();
    if (!valid_timestamp_seconds(target_seconds)) {
        fail("Invalid video GOP timestamp", AVERROR(EINVAL));
        return nullptr;
    }
    if (!valid_input_size(input_size)) {
        fail("Invalid FFmpeg input size", AVERROR(EINVAL));
        return nullptr;
    }

    VideoRemuxSession session;
    if (session.open_input(static_cast<int64_t>(input_size), track_index) < 0) return nullptr;
    if (session.seek_input_to(target_seconds) < 0) return nullptr;

    const AVRational in_tb = session.input_stream->time_base;

    std::vector<PacketPtr> selected_gop;
    double selected_start_seconds = 0;
    double selected_end_seconds = 0;
    int64_t selected_base_ts = 0;

    // Advance GOP-by-GOP until we reach the GOP covering target_seconds (or EOF).
    while (!session.eof) {
        std::vector<PacketPtr> current_gop;
        int64_t min_dts = INT64_MAX;
        int64_t max_end_pts = INT64_MIN;

        while (true) {
            const int status = session.next_video_packet(session.packet);
            if (status == AVERROR_EOF) {
                session.eof = true;
                break;
            }
            if (status < 0) {
                fail("Unable to read video packet for GOP", status);
                return nullptr;
            }

            const bool is_key = (session.packet->flags & AV_PKT_FLAG_KEY) != 0;
            if (session.awaiting_keyframe) {
                if (!is_key) {
                    av_packet_unref(session.packet);
                    continue;
                }
                session.awaiting_keyframe = false;
            } else if (!current_gop.empty() && is_key) {
                av_packet_move_ref(session.pending_packet, session.packet);
                session.has_pending_packet = true;
                break;
            }

            PacketPtr clone(av_packet_alloc());
            if (!clone) {
                av_packet_unref(session.packet);
                fail("Unable to allocate packet buffer for video GOP", AVERROR(ENOMEM));
                return nullptr;
            }
            av_packet_move_ref(clone.get(), session.packet);

            const int64_t pts = clone->pts != AV_NOPTS_VALUE ? clone->pts : clone->dts;
            const int64_t dts = clone->dts != AV_NOPTS_VALUE ? clone->dts : pts;
            if (pts != AV_NOPTS_VALUE) {
                min_dts = std::min(min_dts, dts);
                const int64_t dur = clone->duration > 0 ? clone->duration : session.default_frame_duration_in;
                max_end_pts = std::max(max_end_pts, pts + dur);
            }
            current_gop.push_back(std::move(clone));
        }

        if (current_gop.empty()) break;

        selected_gop = std::move(current_gop);
        selected_base_ts = min_dts != INT64_MAX ? std::max(session.origin, min_dts) : session.origin;
        selected_start_seconds = std::max(0.0, (selected_base_ts - session.origin) * av_q2d(in_tb));
        selected_end_seconds =
            max_end_pts != INT64_MIN
                ? std::max(selected_start_seconds, (max_end_pts - session.origin) * av_q2d(in_tb))
                : selected_start_seconds;

        if (selected_end_seconds >= target_seconds) break;
    }

    if (selected_gop.empty()) {
        fail("No video frames found near requested timestamp", AVERROR_EOF);
        return nullptr;
    }

    if (session.open_output({.emit_header = true, .discont = false}) < 0) return nullptr;

    bool wrote_any = false;
    for (const PacketPtr& pkt : selected_gop) {
        bool wrote = false;
        if (session.write_remuxed_packet(pkt.get(), selected_base_ts, nullptr, AV_NOPTS_VALUE, &wrote) < 0) {
            return nullptr;
        }
        wrote_any = wrote_any || wrote;
    }
    selected_gop.clear();

    if (!wrote_any) {
        fail("No decodable video frames found near requested timestamp", AVERROR_EOF);
        return nullptr;
    }

    if (const int status = av_write_frame(session.output, nullptr); status < 0) {
        fail("Unable to flush video GOP fragment", status);
        return nullptr;
    }
    if (const int status = av_write_trailer(session.output); status < 0) {
        fail("Unable to finalize video GOP MP4", status);
        return nullptr;
    }
    avio_flush(session.output->pb);
    if (session.output->pb->error < 0) {
        fail("Unable to deliver video GOP MP4", session.output->pb->error);
        return nullptr;
    }

    return format_gop_json(selected_start_seconds, selected_end_seconds);
}

} // namespace asb::detail

#endif
