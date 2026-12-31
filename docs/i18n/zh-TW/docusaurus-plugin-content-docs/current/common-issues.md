---
sidebar_position: 5
---

import project from '@site/src/project';

# 常見問題 {#common-issues}

## 一般 {#general}

### 字幕沒有顯示 {#subtitles-arent-showing-up}

可以透過幾種方式在 asbplayer 中隱藏字幕：

- [`切換字幕`](./reference/settings.md#subtitles-keyboard-shortcuts)鍵盤快捷鍵。
- [`切換影片中的字幕軌 X`](./reference/settings.md#subtitles-keyboard-shortcuts)鍵盤快捷鍵。
- `播放 > 播放模式`中的[`顯示字幕`](./reference/settings.md#show-subtitles)選項。

### asbplayer 無法連線至 Anki。顯示例如 'Failed to fetch.' 的錯誤訊息 {#anki-connection-failed}

這可能是廣告封鎖程式造成的：

- 如果你使用 Brave，請確認 asbplayer 沒有被 Shield 封鎖。
- 檢查你的瀏覽器或廣告封鎖程式是否封鎖了請求。可以先開啟瀏覽器的開發者主控台並查看錯誤訊息。

設定錯誤：

- 如果使用網站，請確認 AnkiConnect 允許 asbplayer，方式請見[此處](./getting-started/mining-subtitles.md)。

或是程式錯誤：

- 放眼目前，啟用實驗性網路平台功能已知會造成此問題。請嘗試從 `chrome://flags` 停用這個旗標。
- 在較新版本的 macOS 上，當 Anki 在背景執行時，AnkiConnect 不會回應（[給 macOS 使用者的說明](https://git.sr.ht/~foosoft/anki-connect#notes-for-macos-users)）。

### 使用「更新上一張卡片」功能時，卡片沒有在 Anki 中更新 {#card-not-updating}

使用「更新上一張卡片」時，請確認 Anki 的卡片瀏覽器已關閉。AnkiConnect 有一個[已知問題](https://github.com/FooSoft/anki-connect/issues/82)，當卡片瀏覽器開啟時，卡片看起來不會更新。

### 載入本機檔案時，asbplayer 顯示黑畫面或沒有播放音訊 {#local-video-playback-issues}

不同瀏覽器解碼特定影片與音訊格式的能力不一。請參閱[相容性章節](./compatibility.md#browsers-and-media-formats)。

### 我的彈出式字典擴充功能（例如 Yomitan）無法在側邊欄運作 {#popup-dictionary-in-side-panel}

基於安全考量，瀏覽器不允許將擴充功能指令碼注入其他擴充功能的頁面，因此無法修正。如果你想使用其他擴充功能掃描文字，必須從影片元素中顯示的字幕或是 asbplayer 網站上的字幕清單進行。

### asbplayer 偵測不到串流影片 {#asbplayer-isnt-detecting-streaming-video}

請確認擴充功能詳情中，擴充功能已取得所有網站的存取權。

### 鍵盤快捷鍵沒有作用 {#keyboard-shortcuts-arent-working}

請查看<a href={new URL('?view=settings#keyboard-shortcuts', project.urls.app).href}>鍵盤快捷鍵設定</a>或[鍵盤快捷鍵參考](./reference/settings.md#keyboard-shortcuts)。

另外，如果使用擴充功能：

- 在 Chrome 檢查 `chrome://extensions/shortcuts`，或在 Firefox 檢查 `about:addons` → 齒輪圖示 → `管理擴充功能快捷鍵`。
- 嘗試重新整理頁面並再次載入字幕。
- 嘗試解除安裝並重新安裝擴充功能，然後重新啟動瀏覽器。
- 確認擴充功能沒有安裝兩次。

### asbplayer 無法正確裁切串流影片的截圖 {#screenshot-cropping-issues}

請確認瀏覽器縮放設定為 100%。也可以完全從<a href={new URL('?view=settings#misc-settings', project.urls.app).href}>擴充功能設定</a>停用裁切。

### 使用 JP mining note 製作卡片時遇到問題 {#jp-mining-note-issues}

請參閱這個 [issue](https://github.com/asbplayer/asbplayer/issues/220#issuecomment-1501124166)。

### asbplayer 一直要求錄製音訊的權限 {#repeated-audio-permission-prompts}

asbplayer 目前與 Volume Master 擴充功能不相容。因此你需要停用它。

### 音訊錄音失真、有雜音或斷斷續續 {#garbled-audio-recordings}

這通常是 CPU 效能不足造成的。如果你使用的是筆記型電腦，請確認已連接電源。一般而言，請確認 CPU 沒有被省電模式之類的功能降頻。

### 我使用鍵盤快捷鍵為串流影片開啟 asbplayer 時，什麼都沒發生，頁面也變得沒有回應 {#streaming-shortcut-unresponsive}

這是因為 `chrome://flags` 中啟用了 `Experimental Web Platform features`。請確認停用它後再試一次。

## 標註 {#annotation}

### 啟用或停用軌道的標註 {#enable-or-disable-annotation-for-a-track}

如果下列設定為這些值，標註就會被視為停用：

- 在[`設定 > 標註`](./reference/settings.md#annotation)：
  - [`依已知詞彙為字幕著色`](./reference/settings.md#colorize-subtitles-based-on-known-words)：**關閉**
  - [`允許直接從字幕收集詞彙`](./reference/settings.md#enable-word-collection-from-subtitles)：**關閉**
  - [`自動產生統計`](./reference/settings.md#generate-statistics-automatically)：**關閉**
  - [`顯示詞彙讀音`](./reference/settings.md#display-word-readings)：_未選取任何項目_（空值）
  - [`顯示詞頻`](./reference/settings.md#display-word-frequency)：_未選取任何項目_（空值）
  - [`顯示高低音調（日文）`](./reference/settings.md#display-pitch-accent-japanese)：_未選取任何項目_（空值）
  - [`顯示詞彙釋義`](./reference/settings.md#display-word-definitions)：_未選取任何項目_（空值）
- 在[`設定 > 播放 > 標註`](./reference/settings.md#playback-annotation)：
  - [`暫停時選取第一個符合的詞彙`](./reference/settings.md#select-first-matching-word-on-pause)：永不
  - [`字幕包含這些詞彙時自動暫停`](./reference/settings.md#auto-pause-subtitles-containing-these-words)：無詞彙篩選
  - [`精簡模式下播放包含這些詞彙的字幕`](./reference/settings.md#play-subtitles-containing-these-words-in-condensed-mode)：無詞彙篩選
  - [`快轉模式下，包含這些詞彙的字幕以正常速度播放`](./reference/settings.md#play-subtitles-containing-these-words-at-normal-speed-in-fast-forward-mode)：無詞彙篩選
  - [`字幕包含這些詞彙時重複播放`](./reference/settings.md#repeat-subtitles-containing-these-words)：無詞彙篩選
  - [`播放時顯示這些詞彙`](./reference/settings.md#show-these-words-during-playback)：無詞彙篩選
  - [`依理解度調整快轉速度`](./reference/settings.md#adjust-fast-forward-rate-by-comprehension)：**關閉**

若要為軌道啟用標註，請將上述至少一項設定設為非停用值。某些標註可能只會在懸停時顯示，如果它們[設定為如此](./reference/settings.md#only-display-word-color-on-hover)。

:::tip
除非上述設定有特定值會受惠於其整合功能，否則[`重建 Anki 詞庫`](./reference/settings.md#re-build-anki-word-database)與[`重建 WaniKani 詞庫`](./reference/settings.md#re-build-wanikani-word-database)按鈕會停用。
:::

### 清除 Anki 詞庫 {#clear-anki-word-database}

若要清除軌道的 Anki 詞庫項目，請將[`Anki 單字欄位`](./reference/settings.md#anki-word-fields)與[`Anki 例句欄位`](./reference/settings.md#anki-sentence-fields)設為空值，然後使用[`重建 Anki 詞庫`](./reference/settings.md#re-build-anki-word-database)按鈕。如果按鈕停用，請先[依照這些步驟](#enable-or-disable-annotation-for-a-track)為軌道啟用標註。

### 清除 WaniKani 詞庫 {#clear-wanikani-word-database}

若要清除軌道的 WaniKani 詞庫項目，請將 [WaniKani API 權杖](./reference/settings.md#wanikani-api-token)設為空值，然後使用[`重建 WaniKani 詞庫`](./reference/settings.md#re-build-wanikani-word-database)按鈕。如果按鈕停用，請先[依照這些步驟](#enable-or-disable-annotation-for-a-track)為軌道啟用標註。

### 刪除本機追蹤的詞彙 {#delete-locally-tracked-words}

啟用[**允許直接從字幕收集詞彙**](./reference/settings.md#enable-word-collection-from-subtitles)後，你可以將滑鼠懸停在詞彙上，並使用[標註鍵盤快捷鍵](./reference/settings.md#annotation-keyboard-shortcuts)將其狀態設為**未收集**，如果已設為**已忽略**也一併切換，即可刪除本機追蹤的詞彙。

若要批次刪除本機追蹤的詞彙，請使用[`詞彙瀏覽器`](./reference/settings.md#word-browser)將詞彙標記為**未收集**並移除其標記。你也可以使用[`匯入詞彙`](./reference/settings.md#import-words)功能。

### 全部都是未收集 {#everything-is-uncollected}

如果你不小心啟用了標註，請[依照這些步驟](#enable-or-disable-annotation-for-a-track)停用。

如果詞彙狀態一直沒有從**未收集**改變：

- 如果你依賴本機狀態，請將詞彙匯入本機詞庫，或為軌道開啟[**允許直接從字幕收集詞彙**](./reference/settings.md#enable-word-collection-from-subtitles)並使用[標註鍵盤快捷鍵](./reference/settings.md#annotation-keyboard-shortcuts)設定狀態。
- 如果你依賴 Anki 取得狀態，請確認 Anki 正在執行，且你的 **AnkiConnect URL** 正確。
    - 設定[`Anki 單字欄位`](./reference/settings.md#anki-word-fields)（建議）和／或[`Anki 例句欄位`](./reference/settings.md#anki-sentence-fields)。
    - 執行[`重建 Anki 詞庫`](./reference/settings.md#re-build-anki-word-database)。
    - 詞庫建立後不需要一直開著 Anki，但播放時保持 Anki 開啟可以讓 asbplayer 保持同步。
- 如果你依賴 WaniKani 取得狀態，請確認你的 [`WaniKani API 權杖`](./reference/settings.md#wanikani-api-token)正確。
    - 執行[`重建 WaniKani 詞庫`](./reference/settings.md#re-build-wanikani-word-database)。
    - asbplayer 會在播放時自動與 WaniKani 同步。

### 出現紅色刪除線樣式 {#red-strikethrough-styling-appears}

如果你不小心啟用了標註，請[依照這些步驟](#enable-or-disable-annotation-for-a-track)停用。

這表示處理字幕時發生錯誤，最可能是連線 Yomitan 時發生問題。請檢查瀏覽器主控台的錯誤訊息，如果無法解決問題，請在 asbplayer Discord 尋求協助。
