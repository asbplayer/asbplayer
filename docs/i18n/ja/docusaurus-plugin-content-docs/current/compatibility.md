---
sidebar_position: 7
---

import project from '@site/src/project';

# 互換性 {#compatibility}

## ウェブサイト {#website}

### ブラウザーと音声・動画形式 {#browsers-and-media-formats}

| ブラウザー                     | `mp4` コンテナ | `mkv` コンテナ | `avi` コンテナ |                                        H.264                                         |                                      H.265/HEVC                                      | Dolby Digital / Digital Plus (AC-3 / E-AC-3) | DTS / Dolby TrueHD / MLP |
| --------------------------- | :-------------: | :-------------: | :-------------: | :----------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: | :------------------------------------------: | :----------------------: |
| **Chromiumベースのブラウザー** |        ✓        |        ✓        |                 |                                          ✓                                           |         [プラットフォーム／デコーダーによる](https://www.chromium.org/audio-video/)         |                  ✓ (FFmpeg)                  |        ✓ (FFmpeg)        |
| **Firefox**                 |        ✓        |        ✓        |                 | [OSのコーデックによる](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) | [OSのコーデックによる](https://support.mozilla.org/en-US/kb/audio-and-video-firefox) |                  ✓ (FFmpeg)                  |        ✓ (FFmpeg)        |
| **Safari**                  |        ✓        |                 |                 |                                          ✓                                           |                                          ✓                                           |                      ✓                       |        ✓ (FFmpeg)        |

表中で `✓ (FFmpeg)` と示された項目では、asbplayerが音声を再生可能な形式に自動変換します。対応ブラウザーでは変換中に再生を開始できますが、シークできる範囲は変換済みの音声に限られます。それ以外のブラウザーでは変換の完了を待ちます。<a href={`${project.urls.repo}/blob/main/ffmpeg/README.md`}>asbplayer用にコンパイルされたFFmpegライブラリー</a>は初回使用時にダウンロードされ、オフライン利用向けにキャッシュされます。

## 拡張機能 {#extension}

### ブラウザーと機能 {#browsers-and-features}

|                                  | スクリーンショット | アニメーションWebP（DRMなし） | 音声録音（DRMなし） | 音声録音（DRMあり） | サイドパネル | WebSocketインターフェース |
| -------------------------------- | :---------: | :---------------------: | :-----------------------: | :-------------------: | :--------: | :-----------------: |
| **ほとんどのChromiumベースのブラウザー** |      ✓      |            ✓            |             ✓             |           ✓           |     ✓      |          ✓          |
| **Firefox**                      |      ✓      |                         |             ✓             |                       |     ✓      |          ✓          |
| **Firefox for Android**          |             |                         |             ✓             |                       |            |                     |
| **Kiwi Browser（Android）**       |             |                         |             ✓             |           ✓           |            |                     |
| **Edge Canary（Android）**        |      ✓      |                         |                           |                       |            |                     |

### ストリーミングサービスと字幕検出 {#streaming-services-and-subtitle-detection}

:::tip
以下に記載されていないストリーミングサービスでは、asbplayerは汎用字幕検出を試みます。これは約85%のウェブサイトで動作します。

汎用パーサーが字幕を検出できる場合も、どのウェブサイトについても<a href={`${project.urls.repo}/issues`}>イシュー</a>で専用パーサーをリクエストできます。または、GitHubで独自の実装を<a href={`${project.urls.repo}/pulls`}>PR</a>として提出してください。
:::

| サービス            |                                                                                      互換性                                                                                       | 備考                                                                                                                                                                                                          |
| ------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amazon Prime       |                                                                                            ✓                                                                                             | タイミングが30秒ほどずれることがあります。                                                                                                                                                                             |
| Bandai Channel     |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| BiliBili           |                                                                                            ✓                                                                                             | 中国本土の字幕にはログインが必要な場合があります。asbplayerの字幕セレクターを開く前に、プレーヤーに字幕が表示されるまで待ってください。VPNによって読み込みが遅れたり、セレクターを早く開きすぎるとトラックが表示されなかったりすることがあります。 |
| Crunchyroll        |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Disney Plus        |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| DRTVStart          | ✓ | |
| Dreaming           |                                                                                            ✓                                                                                             |                                                                                                                                                                                                                |
| Emby/Jellyfin      |                                                                                            ✓                                                                                             | ページごとの設定でカスタムドメインを設定してください。                                                                                                                                                      |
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
| osnplus            |                                             osnplusとの互換性は現在不明です。情報をお持ちの場合はお知らせください。                                             |                                                                                                                                                                                                                |
| Plex               |                                                                                            ✓                                                                                             | 外部字幕に対応しています。埋め込み字幕をasbplayerで選択できるようにするには、まずPlexのUIで字幕を選択してください。ページごとの設定でカスタムドメインを設定してください。                       |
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
| その他すべてのウェブサイト |                                                                約85%の精度で汎用字幕検出を試みます。                                                                | 汎用字幕検出とサイトごとの動画・自動同期オプションは、[ストリーミング動画 > ページ > その他のすべてのサイト](./reference/settings.md#all-other-sites)で設定できます。 |

### 外部拡張機能 {#external-extensions}

asbplayer拡張機能と[拡張機能間API](guides/external-extensions.md)を通じて連携するブラウザー拡張機能は次のとおりです。

- [Jiten Reader](https://jiten.moe/reader)
    - (Jiten+、Firefoxのみ) YouTubeの文字起こし字幕をasbplayerに読み込みます。
