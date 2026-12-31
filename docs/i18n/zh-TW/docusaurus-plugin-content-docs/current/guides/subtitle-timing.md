---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# 字幕時間 {#subtitle-timing}

字幕檔案經常不會與載入的影片來源對齊。為了解決這個問題，asbplayer 提供了手動調整字幕時間的方式。

## 鍵盤快捷鍵 {#keyboard-shortcuts}

修正字幕時間最快的方式是使用[字幕偏移鍵盤快捷鍵](../reference/settings.md#subtitle-offset-keyboard-shortcuts)。調整字幕偏移有兩組快捷鍵：

- `Ctrl + Left/Right` 或 `Shift + Left/Right`：將目前時間戳記對齊左側或右側字幕。
- `Ctrl + Shift + Left/Right`：將目前時間戳記向左或向右移動 `100ms`。

最常見的調整方式如下：

1. 等待角色開始說話。
2. 按 `Ctrl + Left/Right`，直到與角色對話相符的字幕出現在畫面上。
3. 按 `Ctrl + Shift + Right/Left`，直到字幕時間與對話精確一致。

## 懸浮介面 {#overlay-ui}

懸浮介面提供的按鈕可執行與上述鍵盤快捷鍵相同的功能。

1. 將最右側區段捲動至**中間**控制項。
2. 點擊左側或右側按鈕，將左側或右側字幕對齊目前時間戳記。
3. 點擊並**按住**左側或右側按鈕，將目前時間戳記向左或向右移動 `100ms`。

<Video src="/video/generated/overlay-ui.mp4" width={392} />
