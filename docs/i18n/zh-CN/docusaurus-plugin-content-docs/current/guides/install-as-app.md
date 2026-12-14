---
sidebar_position: 7
description: 将 asbplayer 安装为渐进式 Web 应用，以便离线使用。
---

import project from '@site/src/project';

# 安装为应用（离线使用） {#install-as-app}

借助 [vite-pwa](https://vite-pwa-org.netlify.app/) 提供的 PWA 支持，<a href={project.urls.app}>网站</a>可以离线使用。下次在联网时访问网站会获取更新。

## 添加到主屏幕 {#add-to-home-screen}

作为渐进式 Web 应用，网站可以添加到移动设备的主屏幕。打开浏览器菜单（iOS 上为共享菜单），然后点按**添加到主屏幕**。

## 使用应用打开文件 {#open-files}

安装后，应用可以接收来自浏览器外部的视频、音频和字幕文件：

- **Android**：从其他应用（例如文件管理器）分享文件，然后在分享面板中选择 asbplayer。
- **桌面（Chrome 和 Edge）**：在文件管理器的**打开方式**菜单中选择 asbplayer 打开文件。

这些文件会像在应用中选择的一样加载。iOS 两者都不支持，因此请从应用内部选择文件。
