---
sidebar_position: 7
---

import project from '@site/src/project';

# 兼容性 {#compatibility}

## 网站 {#website}

### 浏览器和音视频格式 {#browsers-and-media-formats}

| 浏览器                      | `mp4` 容器      | `mkv` 容器      | `avi` 容器      |                                        H.264                                         |                                      H.265/HEVC                                      | Dolby Digital / Digital Plus (AC-3 / E-AC-3) | DTS / Dolby TrueHD / MLP |
| --------------------------- | :-------------: | :-------------: | :-------------: | :----------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: | :------------------------------------------: | :----------------------: |
| **基于 Chromium 的浏览器** |        ✓        |        ✓        |                 |                                          ✓                                           |         [取决于平台/解码器](https://www.chromium.org/audio-video/)                     |                  ✓ (FFmpeg)                  |        ✓ (FFmpeg)        |
| **Firefox**                 |        ✓        |        ✓        |                 | [取决于操作系统编解码器](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) | [取决于操作系统编解码器](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) |                  ✓ (FFmpeg)                  |        ✓ (FFmpeg)        |
| **Safari**                  |        ✓        |                 |                 |                                          ✓                                           |                                          ✓                                           |                      ✓                       |        ✓ (FFmpeg)        |

对于表格中标有 `✓ (FFmpeg)` 的项目，asbplayer 会自动将音频转换为可播放的格式。支持的浏览器可以在转换期间开始播放，但只能定位到已转换的音频部分；其他浏览器则会等待转换完成。首次使用时会下载为 asbplayer 编译的 <a href={`${project.urls.repo}/blob/main/ffmpeg/README.md`}>FFmpeg 库</a>，并缓存以供离线使用。

## 扩展 {#extension}

### 浏览器和功能 {#browsers-and-features}

|                                  | 截图        | 动态 WebP（非 DRM）     | 录音（非 DRM）            | 录音（DRM）           | 侧边栏     | WebSocket 接口      |
| -------------------------------- | :---------: | :---------------------: | :-----------------------: | :-------------------: | :--------: | :-----------------: |
| **大多数基于 Chromium 的浏览器** |      ✓      |            ✓            |             ✓             |           ✓           |     ✓      |          ✓          |
| **Firefox**                      |      ✓      |                         |             ✓             |                       |     ✓      |          ✓          |
| **Firefox for Android**          |             |                         |             ✓             |                       |            |                     |
| **Kiwi Browser (Android)**       |             |                         |             ✓             |           ✓           |            |                     |
| **Edge Canary (Android)**        |      ✓      |                         |                           |                       |            |                     |

### 流媒体服务和字幕检测 {#streaming-services-and-subtitle-detection}

:::tip
对于下方未列出的流媒体服务，asbplayer 可以尝试使用通用字幕检测，尽力适配约 85% 的网站。

即使通用解析器能够检测到字幕，你也可以通过<a href={`${project.urls.repo}/issues`}>问题</a>请求为任意网站开发专用解析器，或在 GitHub 上提交自己的实现<a href={`${project.urls.repo}/pulls`}>PR</a>。
:::

| 服务               |                                                                                       兼容性                                                                                              | 备注                                                                                                                                                                                                           |
| ------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amazon Prime       |                                                                                            ✓                                                                                             | 时间有时会偏差 30 秒                                                                                                                                                                                           |
| Bandai Channel     |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| BiliBili           |                                                                                            ✓                                                                                             | 中国大陆字幕可能需要登录。等待字幕出现在播放器中后，再打开 asbplayer 的字幕选择器；VPN 可能会延迟加载，过早打开选择器可能看不到任何轨道。                      |
| Crunchyroll        |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Disney Plus        |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| DRTVStart          | ✓ | |
| Dreaming           |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Emby/Jellyfin      |                                                                                            ✓                                                                                             | 在网站专用设置中配置自定义域名。                                                                                                                                                                               |
| HBO Max            |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Hulu               |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Hulu JP            |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Internet Archive   | ✓ | |
| iWantTFC           |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Natural Japanese   |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Netflix            |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| NPO Start          |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| NRK TV             |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| OK Ru              |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| osnplus            |                                             目前尚不清楚 osnplus 是否兼容。如有更多信息，请联系我们。                                                                                        |                                                                                                                                                                                                                |
| Plex               |                                                                                            ✓                                                                                             | 支持外部字幕。对于内嵌字幕，请先在 Plex 界面中选择字幕，之后才能在 asbplayer 中选择。在网站专用设置中配置自定义域名。                                   |
| Rakuten Viki       |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Rutube             |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Stremio            |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| SVT Play           |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| TV 2 Play          | ✓ | |
| TVer               |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| UR Play            |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| VK Video           |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Yle Areena         |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| YouTube            |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| 其他所有网站        |                                                     尽力使用通用字幕检测，检测成功率约为 85%。                                                                                              | 在[流媒体视频 > 页面 > 其他所有网站](./reference/settings.md#all-other-sites)中配置通用字幕检测以及各网站的视频和自动同步选项。 |

### 外部扩展 {#external-extensions}

以下浏览器扩展通过[扩展间 API](guides/external-extensions.md)与 asbplayer 扩展集成。

- [Jiten Reader](https://jiten.moe/reader)
    - （Jiten+，仅限 Firefox）将 YouTube 转录字幕加载到 asbplayer。
