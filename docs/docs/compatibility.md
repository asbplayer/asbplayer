---
sidebar_position: 7
---

import project from '@site/src/project';

# Compatibility {#compatibility}

## Website {#website}

### Browsers and audio/video formats {#browsers-and-media-formats}

| Browser                     | `mp4` container | `mkv` container | `ts` / `m2ts` container | `avi` container |                                        H.264                                         |                                      H.265/HEVC                                      | Dolby Digital / Digital Plus (AC-3 / E-AC-3) | DTS / TrueHD / MLP |
| --------------------------- | :-------------: | :-------------: | :---------------------: | :-------------: | :----------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: | :------------------------------------------: | :----------------: |
| **Chromium-based browsers** |        ✓        |        ✓        |       ✓ (FFmpeg)        |                 |                                          ✓                                           |         [Depends on platform/decoder](https://www.chromium.org/audio-video/)         |                  ✓ (FFmpeg)                  |     ✓ (FFmpeg)     |
| **Firefox**                 |        ✓        |        ✓        |       ✓ (FFmpeg)        |                 | [Depends on OS codecs](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) | [Depends on OS codecs](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) |                  ✓ (FFmpeg)                  |     ✓ (FFmpeg)     |
| **Safari**                  |        ✓        |   ✓ (FFmpeg)    |       ✓ (FFmpeg)        |                 |                                          ✓                                           |                                          ✓                                           |                      ✓                       |     ✓ (FFmpeg)     |

For the items in the matrix marked with `✓ (FFmpeg)`, asbplayer automatically adapts unsupported containers (MKV, TS, M2TS, MTS), `hev1`-tagged HEVC MP4s, and audio codecs on demand so playback and seeking work right away. The <a href={`${project.urls.repo}/blob/main/ffmpeg/README.md`}>FFmpeg library compiled for asbplayer</a> is downloaded on first use and cached for offline use.

## Extension {#extension}

### Browsers and features {#browsers-and-features}

|                                  | Screenshots | Animated WebP (non-DRM) | Audio Recording (non-DRM) | Audio Recording (DRM) | Side Panel | WebSocket Interface |
| -------------------------------- | :---------: | :---------------------: | :-----------------------: | :-------------------: | :--------: | :-----------------: |
| **Most Chromium-based browsers** |      ✓      |            ✓            |             ✓             |           ✓           |     ✓      |          ✓          |
| **Firefox**                      |      ✓      |                         |             ✓             |                       |     ✓      |          ✓          |
| **Firefox for Android**          |             |                         |             ✓             |                       |            |                     |
| **Kiwi Browser (Android)**       |             |                         |             ✓             |           ✓           |            |                     |
| **Edge Canary (Android)**        |      ✓      |                         |                           |                       |            |                     |

### Streaming services and subtitle detection {#streaming-services-and-subtitle-detection}

:::tip
For streaming services not listed below, asbplayer can attempt a best-effort generic subtitle detection which works for ~85% of websites.

You can always request a dedicated parser for any website, even if the generic parser detects subtitles, through an <a href={`${project.urls.repo}/issues`}>issue</a> or submit your own implementation in a <a href={`${project.urls.repo}/pulls`}>PR</a> on GitHub.
:::

:::note
Ads, pre-roll promos or trailers, and other inserted clips can throw off subtitle timing on streaming services that stitch them into the same video stream. If subtitles drift out of sync after an ad or pre-roll, adjust the [subtitle timing](./guides/subtitle-timing.md) manually or refresh the page.
:::

| Service            |                                          Compatibility                                           | Notes                                                                                                                                                                                                          |
| ------------------ | :----------------------------------------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amazon Prime       |                                                ✓                                                 |                                                                                                                                                                                                                |
| Bandai Channel     |                                                ✓                                                 |                                                                                                                                                                                                                |
| BiliBili           |                                                ✓                                                 | Mainland subtitles may require login. Wait for subtitles to appear in the player before opening asbplayer's subtitle selector; a VPN may delay loading, and opening the selector too early may show no tracks. |
| Crunchyroll        |                                                ✓                                                 |                                                                                                                                                                                                                |
| Disney Plus        |                                                ✓                                                 |                                                                                                                                                                                                                |
| DRTVStart          |                                                ✓                                                 |                                                                                                                                                                                                                |
| Dreaming           |                                                ✓                                                 |                                                                                                                                                                                                                |
| Emby/Jellyfin      |                                                ✓                                                 | Configure custom domains from the page-specific settings.                                                                                                                                                      |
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
| osnplus            | Compatibility with osnplus is currently unknown. Reach out if you have more information on this. |                                                                                                                                                                                                                |
| Plex               |                                                ✓                                                 | Supports external subtitles. As for embedded subtitles, first select them from Plex UI to make them selectable from asbplayer. Configure custom domains from the page-specific settings.                       |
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
| All Other Websites |                    Best-effort generic subtitle detection with ~85% efficacy.                    | Configure generic subtitle detection and per-site video/auto-sync options under [Streaming video > Pages > All Other Sites](./reference/settings.md#all-other-sites).                                          |

### External extensions {#external-extensions}

The following are browser extensions that integrate with the asbplayer extension via its [extension-extension API](guides/external-extensions.md).

- [Jiten Reader](https://jiten.moe/reader)
    - (Jiten+, Firefox only) Loads transcribed YouTube subtitles into asbplayer.
