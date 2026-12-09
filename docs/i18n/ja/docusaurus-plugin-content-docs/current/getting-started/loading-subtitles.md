---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 字幕を読み込む {#loading-subtitles}

asbplayerを使うには、まず動画ソースに字幕を読み込みます。

## ストリーミング動画 {#streaming-video}

1. ChromiumベースのブラウザーではGoogleの<a href={project.extension.chrome.storeUrl}>ウェブストア</a>から、FirefoxではMozillaの<a href={project.extension.firefox.storeUrl}>アドオンストア</a>から、または<a href={`${project.urls.repo}/releases/latest`}>GitHubリリース</a>から拡張機能をインストールします。

    :::warning
    Firefoxではasbplayerの一部の機能を利用できません。[互換性](../compatibility.md#extension)のセクションを参照してください。  
    :::

2. ブラウザーのツールバーにある🧩アイコンをクリックし、asbplayer → **サイドパネル**を選択します。

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="ブラウザーのツールバーから開いたasbplayerのポップアップ。サイドパネルボタンのツールチップが表示されている"
        />
    </div>

3. **字幕を読み込む**をクリックして、現在のページにある動画に字幕を読み込みます。

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="字幕を読み込むボタンが選択されたasbplayerのサイドパネル"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="動画に重ねて開かれたasbplayerの字幕ダイアログ。検出された字幕トラックが選択されている"
        width={460}
    />
</div>

### Android {#android}

[Androidガイド](../guides/mobile.md#android)を参照してください。

## 動画ファイル {#video-files}

1. <a href={project.urls.app}>ウェブサイト</a>を開きます。
2. 動画ファイルと字幕ファイルをウェブサイトにドラッグ＆ドロップします。
