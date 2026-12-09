---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 加载字幕 {#loading-subtitles}

使用 asbplayer 的第一步是将字幕加载到视频源上。

## 流媒体视频 {#streaming-video}

1. Chromium 内核浏览器可从 Google 的<a href={project.extension.chrome.storeUrl}>网上应用店</a>安装扩展程序，Firefox 可从 Mozilla 的<a href={project.extension.firefox.storeUrl}>附加组件商店</a>安装，也可以从<a href={`${project.urls.repo}/releases/latest`}>GitHub 发布页</a>安装。

    :::warning
    asbplayer 在 Firefox 上缺少部分功能。请参阅[兼容性](../compatibility.md#extension)部分。  
    :::

2. 点击浏览器工具栏中的 🧩 图标 → asbplayer → **侧边栏**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="从浏览器工具栏打开的 asbplayer 弹出窗口，显示侧边栏按钮的提示"
        />
    </div>

3. 点击**加载字幕**，即可为当前页面上的任意视频加载字幕。

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="asbplayer 侧边栏中已选中加载字幕按钮"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="视频上方打开的 asbplayer 字幕对话框，已选中检测到的字幕轨道"
        width={460}
    />
</div>

### Android {#android}

请参阅 [Android 指南](../guides/mobile.md#android)。

## 视频文件 {#video-files}

1. 打开<a href={project.urls.app}>网站</a>。
2. 将视频和字幕文件拖放到网站中。
