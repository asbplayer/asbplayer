---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 加载字幕 {#loading-subtitles}

使用 asbplayer 的第一步，是为视频来源加载字幕。

## 流媒体视频 {#streaming-video}

1. 通过 Google 面向基于 Chromium 的浏览器的<a href={project.extension.chrome.storeUrl}>网上应用店</a>、Mozilla 面向 Firefox 的<a href={project.extension.firefox.storeUrl}>附加组件商店</a>或<a href={`${project.urls.repo}/releases/latest`}>GitHub 版本</a>安装扩展程序。

    :::warning
    asbplayer 在 Firefox 上缺少部分功能。请参阅[兼容性](../compatibility.md#extension)一节。
    :::

2. 点击浏览器工具栏中的 🧩 图标 → asbplayer → **打开侧边栏**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. 点击**加载字幕**，即可为当前页面中的任意视频加载字幕。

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

请参阅 [Android 指南](../guides/mobile.md#android)。

## 视频文件 {#video-files}

1. 打开<a href={project.urls.app}>网站</a>。
2. 将视频和字幕文件拖放到网站中。
