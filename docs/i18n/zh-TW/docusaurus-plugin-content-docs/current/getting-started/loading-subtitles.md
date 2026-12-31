---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 載入字幕 {#loading-subtitles}

使用 asbplayer 的第一步是為影片來源載入字幕。

## 串流影片 {#streaming-video}

1. 從 Google <a href={project.extension.chrome.storeUrl}>線上應用程式商店</a>（適用於 Chromium 瀏覽器）、Mozilla <a href={project.extension.firefox.storeUrl}>附加元件商店</a>（適用於 Firefox），或從 <a href={`${project.urls.repo}/releases/latest`}>GitHub 發行版本</a>安裝擴充功能。

    :::warning
    Firefox 上的 asbplayer 缺少部分功能。請參閱[相容性](../compatibility.md#extension)章節。
    :::

2. 點擊瀏覽器工具列中的 🧩 圖示 → asbplayer → **側邊欄**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="從瀏覽器工具列開啟的 asbplayer 彈出視窗，顯示側邊欄按鈕的工具提示"
        />
    </div>

3. 點擊**載入字幕**，為目前頁面上的任何影片載入字幕。

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="asbplayer 側邊欄，其中載入字幕按鈕處於選取狀態"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="在影片上方開啟的 asbplayer 字幕對話框，已選取偵測到的字幕軌道"
        width={460}
    />
</div>

### Android {#android}

請參閱 [Android 指南](../guides/mobile.md#android)。

## 影片檔案 {#video-files}

1. 開啟<a href={project.urls.app}>網站</a>。
2. 將影片與字幕檔案拖放至網站中。
