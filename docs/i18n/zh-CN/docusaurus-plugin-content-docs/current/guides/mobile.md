---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android 和 iOS {#mobile}

虽然使用体验不如桌面端丰富，但仍可在 Android 和 iOS 设备上使用 asbplayer。

## 网站 {#website}

<a href={project.urls.app}>网站</a>可在 Android 和 iOS 上使用。在移动设备上，视频暂停时会在顶部显示**浮层界面**，并可使用触控手势进行播放和搜索。

网站也可以作为渐进式 Web 应用安装到主屏幕，以便离线使用。PWA 设置方法请参阅[安装为应用（离线使用）](./install-as-app.md#add-to-home-screen)。

:::note
iOS 版 Safari 不支持持久化本地文件句柄（File System Access API），因此关闭应用后，**恢复上次会话**无法自动重新打开本地视频文件。开始新会话时，请从“文件”应用中再次选择视频文件。
:::

### 媒体控制与后台播放 {#media-controls}

视频会显示在设备的媒体控制中，例如锁定屏幕、iOS 的控制中心或 Android 的媒体通知，并显示标题和视频画面。你可以在这里播放、暂停、拖动进度，以及按设定的[搜索间隔](../reference/settings.md#seek-interval-seconds)向前或向后跳转。切换到其他应用或锁定屏幕后，播放仍会继续。

:::note
在 iOS 上，无论你是在应用中暂停还是在媒体控制中暂停，视频暂停超过几秒后，应用处于后台时通过媒体控制播放都无法工作。媒体控制会显示正在播放，但没有声音，视频也不会前进。请打开应用，然后暂停再播放以继续。这是一个 [WebKit 问题](https://bugs.webkit.org/show_bug.cgi?id=243258)。
:::

### 画中画 {#picture-in-picture}

如果浏览器支持，底部控制栏会显示一个 **PiP** 按钮，将视频放入浮动窗口，让你在使用其他应用时继续观看。

### 视频手势 {#video-gestures}

- **轻点一次**视频（或黑边区域）可切换播放和暂停。
- 在屏幕外侧 35% 区域**向左或向右轻点两次**，可在不中断播放的情况下按设定的[搜索间隔](../reference/settings.md#seek-interval-seconds)向后或向前跳转。同一侧快速连续轻点会持续累加跳转距离。
- **向左或向右滑动**可跳转到上一条字幕（向左滑动）或下一条字幕（向右滑动）的开头。
- **轻点字幕或单词**可显示悬停字幕词汇标注（例如仅悬停时显示的读音、释义弹窗、高亮或模糊字幕）。轻点其他单词可切换；再次轻点或轻点字幕外部可关闭。
- 拖动底部控件中的**时间轴**，可在实时查看时间戳预览的同时搜索（松开时执行跳转）。
- 启用硬字幕模糊时，可通过触控**拖动或调整模糊遮罩大小**。

### 移动端浮层 {#mobile-overlay}

播放暂停时（或录制期间），视频顶部会显示移动端浮层条。

- 在中央读数上**向上或向下滑动**，可切换三种模式：
    1. **当前时间戳**（`0:00`）
    2. **字幕偏移**（`±0.00`）
    3. **播放速度**（`×1.00`）
- **轻点偏移或播放速度读数**可直接输入准确值。
- **轻点读数旁边的 `<` 或 `>`**：
    - 在**时间戳**模式下，跳转到上一条或下一条字幕（未加载字幕时，按设定的[搜索间隔](../reference/settings.md#seek-interval-seconds)跳转）。
    - 在**字幕偏移**模式下，调整偏移量，使上一条或下一条字幕与当前时间戳对齐。
    - 在**播放速度**模式下，按设定的[播放速度调整步长](../reference/settings.md#playback-speed-adjust-step)降低或提高速度。
- **按住 `<` 或 `>`**可持续调整字幕偏移（偏移模式下每次 ±100 毫秒），或按设定的[播放速度调整步长](../reference/settings.md#playback-speed-adjust-step)反复调整播放速度（速度模式下）。
- 浮层上的**操作按钮**：
    - **挖掘 / 录制**：轻点可挖掘当前字幕（未加载字幕或正在录制时，则开始/停止手动录制）。**按住**可打开捕获菜单：即使已加载字幕也可**开始录制**、**复制**当前字幕，或通过**截图**将最近挖掘卡片的截图替换为当前画面。
    - **字幕**：轻点可打开或关闭所有字幕。加载了多条字幕轨道时，**按住**可分别打开或关闭视频字幕轨道。
    - **播放模式和配方**：轻点可切换播放模式和配方。
    - **单词状态**（在已启用[**启用从字幕收集单词**](../reference/settings.md#enable-word-collection-from-subtitles)的轨道上轻点单词后显示）：轻点标签图标可设置单词状态或切换**忽略**状态。

### 字幕列表 {#subtitle-list}

竖屏时，字幕列表位于视频下方；横屏时，位于视频旁边。两种方向都可以通过视频控件显示或隐藏列表。

- **轻点字幕**可跳转到该字幕。轻点单词会显示其悬停字幕词汇标注。启用[**启用从字幕收集单词**](../reference/settings.md#enable-word-collection-from-subtitles)后，还会在角落显示标签按钮，以设置单词状态或切换**忽略**状态。单指长按仍会使用原生文本选择功能（用于复制或查词）。
- **用两根手指按住字幕行**可进入多选模式，然后**轻点其他行**进行选择或取消选择；同时仍可用一根手指正常滚动。轻点顶部栏中的**挖掘**可一起挖掘所选范围，轻点**取消**（或取消选择最后一行）可退出。
- 在字幕列表任意位置**用三根手指拖动**（或拖动列表边缘）可调整大小（竖屏时上下拖动，横屏时左右拖动）。竖屏时，列表会吸附到与视频宽高比相符的高度，但仍可继续向任一方向调整；横屏时，视频与屏幕边缘对齐后列表不再缩小。
- **用三根手指按住字幕列表**可打开**查找**搜索栏（相当于触控操作 `Ctrl+F` / `Cmd+F`）。

## 在 PC 上连接 AnkiConnect 和 Yomitan {#connecting-to-pc}

在 Android 上，可以直接在设备上运行 [AnkiConnect Android](#anki-integration)。如果无法使用、想将内容挖掘到桌面版 Anki、使用 iOS，或想通过 [yomitan-api](https://github.com/yomidevs/yomitan-api) 使用[字幕词汇标注](./annotation.md)，可以将移动版 asbplayer 连接到 PC 上运行的 AnkiConnect 和 `yomitan-api`。

最简单可靠的方式是使用 [Tailscale](https://tailscale.com/)。个人使用免费，在家中和远程环境下都能稳定运行，可自动提供 HTTPS，并且比直接公开本地端口安全得多。

1. 在 PC 和移动设备上安装并登录 [Tailscale](https://tailscale.com/)，然后在 Tailscale 管理控制台中启用 HTTPS 证书。
2. 在 PC 上通过 tailnet 上的 HTTPS 暴露 AnkiConnect（`8765`）以及可选的 `yomitan-api`（`19633`）：

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api（用于字幕词汇标注）
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. 在已连接 Tailscale 的移动设备上，打开 asbplayer 设置，将[**AnkiConnect URL**](../reference/settings.md#ankiconnect-url)和[**Yomitan API URL**](../reference/settings.md#yomitan-api-url)设置为 `tailscale serve` 显示的 `https://<machine>.<tailnet>.ts.net:8765` 和 `:19633` URL。
4. 在 PC 上将 Tailscale 配置为无人值守模式，使其在启动时自动持续运行。AnkiConnect 需要保持 **Anki** 运行，`yomitan-api` 则需要**桌面浏览器**保持运行。

:::note
不使用 Tailscale 等工具直接连接（例如通过本地 LAN IP）需要额外配置；没有端口转发时无法远程使用，而且由于 asbplayer 网站通过 HTTPS 托管，浏览器的混合内容规则可能会阻止连接。
:::

## Android {#android}

浏览器扩展程序和 AnkiConnect Android 是 Android 设备专用功能。

### 扩展程序 {#extension}

:::warning
**许多功能不可用**：**侧边栏**、**截图**和 **WebSocket 接口**。各浏览器支持和不支持的功能请参阅[兼容性](../compatibility.md#browsers-and-features)部分中的表格。
:::

与网站一样，与 asbplayer 扩展程序交互的主要方式是使用**浮层界面**。扩展程序不支持侧边栏，因此**需要从浏览器扩展程序菜单中选择 asbplayer 按钮来加载字幕**。虽然不需要使用（蓝牙）键盘，但对于喜欢使用扩展程序[键盘快捷键](../reference/settings.md#keyboard-shortcuts)的用户来说会很方便。

以下 Android 浏览器可以安装 asbplayer。

#### Firefox for Android {#firefox-for-android}

从<a href={project.extension.firefoxAndroid.storeUrl}>AMO 页面</a>安装 asbplayer。Firefox for Android 与 Firefox 存在相同限制：无法录制 DRM 保护流媒体的音频。

#### Edge Canary {#edge-canary}

Edge Canary 是另一款基于 Chromium、可以运行扩展程序的移动浏览器。截至本文撰写时，Edge Canary 上的 asbplayer 不支持录音。
在 Edge Canary 上安装 asbplayer：

1. 从<a href={`${project.urls.repo}/releases/latest`}>发布页</a>下载 asbplayer 的 `crx` 文件。
2. 如果尚未启用，请在 Edge Canary 设置中打开“关于 Microsoft Edge”，并多次轻点版本号以启用开发者模式。
3. 在**开发者选项**中轻点**通过 crx 安装扩展程序**，然后选择刚下载的 `crx` 文件。

#### Kiwi Browser（已停止开发） {#kiwi-browser-discontinued}

Kiwi Browser 是一款基于 Chromium、可以运行扩展程序的移动浏览器。但它已停止开发，只能从其 [GitHub 页面](https://github.com/kiwibrowser/src.next/releases)安装。安装 Kiwi Browser 后，可以从 Chrome 的<a href={project.extension.chrome.storeUrl}>网上应用店</a>安装 asbplayer。

### Anki 集成 {#anki-integration}

安装 [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid)，即可在设备上本地集成 Anki；如果想连接桌面版 Anki，请参阅[在 PC 上连接 AnkiConnect 和 Yomitan](#connecting-to-pc)。
