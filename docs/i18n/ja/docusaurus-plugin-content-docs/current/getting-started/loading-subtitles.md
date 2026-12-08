---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 字幕の読み込み {#loading-subtitles}

asbplayerを使うには、まず動画ソースに字幕を読み込みます。

## ストリーミング動画 {#streaming-video}

1. Chromiumベースのブラウザー向けのGoogleの<a href={project.extension.chrome.storeUrl}>ウェブストア</a>、Firefox向けのMozillaの<a href={project.extension.firefox.storeUrl}>アドオンストア</a>、または<a href={`${project.urls.repo}/releases/latest`}>GitHubリリース</a>から拡張機能をインストールします。

    :::warning
    [互換性](../compatibility.md#extension)のセクションに記載のとおり、Firefoxではasbplayerの一部機能を利用できません。
    :::

2. ブラウザーのツールバーにある🧩アイコンをクリックし、asbplayer → **サイドパネルを開く**を選択します。

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. 現在のページにある動画に字幕を読み込むには、**字幕を読み込む**をクリックします。

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="The asbplayer side panel with the Load Subtitles button selected"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="The asbplayer subtitle dialog opened over a video, with a detected subtitle track selected"
        width={460}
    />
</div>

### Android {#android}

[Androidガイド](../guides/mobile.md#android)を参照してください。

## 動画ファイル {#video-files}

1. <a href={project.urls.app}>ウェブサイト</a>を開きます。
2. 動画ファイルと字幕ファイルをウェブサイトにドラッグ＆ドロップします。
