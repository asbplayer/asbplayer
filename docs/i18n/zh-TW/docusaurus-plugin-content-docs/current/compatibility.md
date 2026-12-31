---
sidebar_position: 7
---

import project from '@site/src/project';

# 相容性 {#compatibility}

## 網站 {#website}

### 瀏覽器與音訊／影片格式 {#browsers-and-media-formats}

| 瀏覽器                     | `mp4` 容器 | `mkv` 容器 | `avi` 容器 |                                        H.264                                         |                                      H.265/HEVC                                      | Dolby Digital / Digital Plus (AC-3 / E-AC-3) | DTS / Dolby TrueHD / MLP |
| --------------------------- | :-------------: | :-------------: | :-------------: | :----------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: | :------------------------------------------: | :----------------------: |
| **Chromium 瀏覽器** |        ✓        |        ✓        |                 |                                          ✓                                           |         [取決於平台／解碼器](https://www.chromium.org/audio-video/)         |                  ✓ (FFmpeg)                  |        ✓ (FFmpeg)        |
| **Firefox**                 |        ✓        |        ✓        |                 | [取決於作業系統編解碼器](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) | [取決於作業系統編解碼器](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) |                  ✓ (FFmpeg)                  |        ✓ (FFmpeg)        |
| **Safari**                  |        ✓        |                 |                 |                                          ✓                                           |                                          ✓                                           |                      ✓                       |        ✓ (FFmpeg)        |

對於矩陣中標示 `✓ (FFmpeg)` 的項目，asbplayer 會自動將音訊轉換成可播放的格式。支援的瀏覽器可以在轉換進行時開始播放，但只能在已轉換的音訊範圍內跳轉；其他瀏覽器則會等待轉換完成。為 asbplayer 編譯的 <a href={`${project.urls.repo}/blob/main/ffmpeg/README.md`}>FFmpeg 程式庫</a>會在首次使用時下載，並快取供離線使用。

## 擴充功能 {#extension}

### 瀏覽器與功能 {#browsers-and-features}

|                                  | 截圖 | 動態 WebP（非 DRM） | 音訊錄製（非 DRM） | 音訊錄製（DRM） | 側邊欄 | WebSocket 介面 |
| -------------------------------- | :---------: | :---------------------: | :-----------------------: | :-------------------: | :--------: | :-----------------: |
| **大多數 Chromium 瀏覽器** |      ✓      |            ✓            |             ✓             |           ✓           |     ✓      |          ✓          |
| **Firefox**                      |      ✓      |                         |             ✓             |                       |     ✓      |          ✓          |
| **Android 版 Firefox**          |             |                         |             ✓             |                       |            |                     |
| **Kiwi Browser (Android)**       |             |                         |             ✓             |           ✓           |            |                     |
| **Edge Canary (Android)**        |      ✓      |                         |                           |                       |            |                     |

### 串流服務與字幕偵測 {#streaming-services-and-subtitle-detection}

:::tip
對於下方未列出的串流服務，asbplayer 可以嘗試盡力而為的通用字幕偵測，適用於約 85% 的網站。

即使通用解析器能偵測到字幕，你仍可透過 <a href={`${project.urls.repo}/issues`}>issue</a> 要求為任何網站提供專用解析器，或在 GitHub 上透過 <a href={`${project.urls.repo}/pulls`}>PR</a> 提交自己的實作。
:::

:::note
廣告、片頭宣傳或預告片，以及其他插入的片段，可能會使將這些內容串接進同一影片串流的串流服務出現字幕時間偏差。如果廣告或片頭後字幕失去同步，請手動調整[字幕時間](./guides/subtitle-timing.md)或重新整理頁面。
:::

| 服務            |                                          相容性                                           | 備註                                                                                                                                                                                                          |
| ------------------ | :----------------------------------------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amazon Prime       |                                                ✓                                                 |                                                                                                                                                                                                                |
| Bandai Channel     |                                                ✓                                                 |                                                                                                                                                                                                                |
| BiliBili           |                                                ✓                                                 | 中國大陸的字幕可能需要登入。請等字幕出現在播放器中後再開啟 asbplayer 的字幕選擇器；VPN 可能會延遲載入，太早開啟選擇器可能看不到任何軌道。 |
| Crunchyroll        |                                                ✓                                                 |                                                                                                                                                                                                                |
| Disney Plus        |                                                ✓                                                 |                                                                                                                                                                                                                |
| DRTVStart          |                                                ✓                                                 |                                                                                                                                                                                                                |
| Dreaming           |                                                ✓                                                 |                                                                                                                                                                                                                |
| Emby/Jellyfin      |                                                ✓                                                 | 從頁面專屬設定中設定自訂網域。                                                                                                                                                      |
| HBO Max            |                                                ✓                                                 |                                                                                                                                                                                                                |
| Hulu               |                                                ✓                                                 |                                                                                                                                                                                                                |
| Hulu JP            |                                                ✓                                                 |                                                                                                                                                                                                                |
| Internet Archive   |                                                ✓                                                 |                                                                                                                                                                                                                |
| iWantTFC           |                                                ✓                                                 |                                                                                                                                                                                                                |
| Natural Japanese   |                                                ✓                                                 |                                                                                                                                                                                                                |
| Netflix            |                                                ✓                                                 |                                                                                                                                                                                                                |
| NPO Start          |                                                ✓                                                 |                                                                                                                                                                                                                |
| NRK TV             |                                                ✓                                                 |                                                                                                                                                                                                                |
| OK Ru              |                                                ✓                                                 |                                                                                                                                                                                                                |
| osnplus            | 目前不確定 osnplus 的相容性。如果你有更多相關資訊，歡迎與我們聯繫。 |                                                                                                                                                                                                                |
| Plex               |                                                ✓                                                 | 支援外部字幕。至於內嵌字幕，請先在 Plex UI 中選取，才能在 asbplayer 中選取。從頁面專屬設定中設定自訂網域。                       |
| Rakuten Viki       |                                                ✓                                                 |                                                                                                                                                                                                                |
| Rutube             |                                                ✓                                                 |                                                                                                                                                                                                                |
| Stremio            |                                                ✓                                                 |                                                                                                                                                                                                                |
| SVT Play           |                                                ✓                                                 |                                                                                                                                                                                                                |
| TV 2 Play          |                                                ✓                                                 |                                                                                                                                                                                                                |
| TVer               |                                                ✓                                                 |                                                                                                                                                                                                                |
| UR Play            |                                                ✓                                                 |                                                                                                                                                                                                                |
| Viaplay            |                                                ✓                                                 |                                                                                                                                                                                                                |
| VK Video           |                                                ✓                                                 |                                                                                                                                                                                                                |
| Yle Areena         |                                                ✓                                                 |                                                                                                                                                                                                                |
| YouTube            |                                                ✓                                                 |                                                                                                                                                                                                                |
| 所有其他網站 |                    盡力而為的通用字幕偵測，有效率約 85%。                    | 在[串流影片 > 頁面 > 所有其他網站](./reference/settings.md#all-other-sites)設定通用字幕偵測與各網站影片／自動同步選項。                                          |

### 外部擴充功能 {#external-extensions}

以下是透過[擴充功能對擴充功能 API](guides/external-extensions.md)與 asbplayer 擴充功能整合的瀏覽器擴充功能。

- [Jiten Reader](https://jiten.moe/reader)
    - （Jiten+，僅限 Firefox）將轉錄的 YouTube 字幕載入 asbplayer。
