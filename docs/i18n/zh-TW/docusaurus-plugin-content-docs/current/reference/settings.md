---
sidebar_position: 1
---

import project from '@site/src/project';

import NoteAddIcon from '@site/src/components/NoteAddIcon';

# 設定 {#settings}

## <a href={new URL('?view=settings#anki-settings', project.urls.app).href}>Anki</a> {#anki}

### AnkiConnect URL {#ankiconnect-url}

Anki 中作為外掛執行的 AnkiConnect 伺服器 URL。

### AnkiConnect API 金鑰 {#ankiconnect-api-key}

啟用 API 金鑰保護時，在 AnkiConnect 中設定的 API 金鑰。

### 更新卡片後重新整理 Anki 卡片瀏覽器 {#refresh-anki-card-browser}

啟用後，asbplayer 更新卡片時會重新整理已開啟的 Anki 卡片瀏覽器，讓欄位顯示目前的值。這可能會將卡片瀏覽器視窗移至前景。此設定預設為停用。

### 牌組 {#deck}

卡片要傳送到的 Anki 牌組。

### 筆記類型 {#note-type}

卡片使用的 Anki 筆記類型。筆記類型為卡片定義「模型」與「檢視」，更具體地說，是一組卡片欄位，以及決定如何在卡片正反面呈現這些欄位的 HTML 範本。

### 卡片欄位 {#card-fields}

每個卡片欄位設定會決定哪些內容對應到已設定筆記類型的哪個欄位。**欄位標籤** — 句子、釋義、單字、圖片、音訊或 URL — 是**內容**，而**欄位值**則是**筆記類型中的欄位**。

欄位會依設定中的順序顯示在 **Anki 匯出對話框**中。可以使用 **⋮ 選單** → **下移**或**上移**來變更順序。

| 欄位                 | 內容                                            |
| --------------------- | -------------------------------------------------- |
| 句子（所有軌道） | 挖掘時間點的所有字幕               |
| 釋義            | 使用者提供的詞彙釋義                  |
| 單字                  | 使用者提供的詞彙                             |
| 音訊                 | 從影片來源錄製的音訊                   |
| 圖片                 | 影片來源的截圖                         |
| 來源                | 字幕檔案或影片名稱與時間戳記          |
| URL                   | 從串流影片挖掘卡片時的目前 URL |
| 字幕軌道 1      | 挖掘時間點軌道 1 的字幕      |
| 字幕軌道 2      | 挖掘時間點軌道 2 的字幕      |
| 字幕軌道 3      | 挖掘時間點軌道 3 的字幕      |
| 自訂欄位         | 使用者提供的值                               |

### 標籤 {#tags}

每張卡片預設附帶的標籤。

## <a href={new URL('?view=settings#mining-settings', project.urls.app).href}>挖掘</a> {#mining}

### 挖掘按鈕預設操作 {#mining-button-default-action}

「挖掘按鈕」<NoteAddIcon/> 是指**懸浮介面**中最左側的按鈕，以及**字幕清單**中字幕旁的按鈕。此設定會決定這些按鈕的行為。

| 設定                 | 行為                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 顯示 Anki 對話框        | 將目標字幕記錄至挖掘紀錄並顯示 **Anki 匯出對話框**                                                                                                                               |
| 更新上一張卡片        | 將目標字幕記錄至挖掘紀錄，並使用 asbplayer 提供的所有內容更新已設定牌組中的上一張卡片 — 使用者提供的釋義、單字與自訂欄位以外的所有欄位 |
| 顯示更新卡片對話框 | 將目標字幕記錄至挖掘紀錄，並顯示用 asbplayer 提供的內容更新上一張卡片的對話框                                                                                |
| 匯出卡片             | 將目標字幕記錄至挖掘紀錄，並*僅*使用 asbplayer 提供的內容匯出卡片 — 使用者提供的釋義、單字與自訂欄位以外的所有欄位                            |
| 無                    | 將目標字幕記錄至挖掘紀錄                                                                                                                                                               |

### 挖掘後播放狀態 {#post-mining-playback-state}

設定觸發挖掘動作後所需的播放狀態。

| 設定 | 行為 |
| --- | --- |
| 保持挖掘前的狀態 | 恢復開始挖掘前的播放狀態（預設） |
| 一律播放 | 挖掘結束後恢復播放 |
| 一律暫停 | 挖掘結束後保持暫停 |

### 挖掘時將字幕複製至剪貼簿 {#copy-mined-subtitles-to-clipboard}

啟用後，每次觸發挖掘動作時都會將目標字幕複製到剪貼簿。

### 一律將字幕文字填入句子欄位 {#always-use-subtitle-text-for-sentence-field}

啟用後，會以所有軌道中挖掘的字幕文字填入句子欄位，即使外部應用程式提供不同的句子文字。搭配 [Yomitan 挖掘](../guides/one-click-mining.md)時很實用。

### 更新上一張卡片時，一併更新相同字幕卡片的例句 {#update-sentence-for-cards-with-the-same-subtitle-text}

啟用後，**更新上一張卡片**挖掘動作也會替換連續建立且現有句子與匯出句子相符的筆記中的句子欄位，以及任何已設定的字幕軌道 1–3 欄位。更新時會盡量保留每則筆記的突顯。沒有匯出文字的軌道欄位會保持不變。如果字幕欄位與非字幕欄位（例如釋義）共用同一個 Anki 欄位，句子更新會在較早的筆記中讓該欄位保持不變。

此設定會複製目前匯出所選取的句子。啟用[**一律將字幕文字填入句子欄位**](#always-use-subtitle-text-for-sentence-field)可使用完整的挖掘字幕文字。[圖片／音訊更新](#update-all-cards-with-the-same-subtitle-text)則獨立於此設定。

比對使用主要句子欄位、忽略句子標記，並接受任一句子包含另一句子，因此只包含第一行的筆記也能符合完整字幕。搜尋範圍包含過去兩個 Anki 日內新增的筆記，並在第一個不同或缺少句子時停止。必須設定句子欄位且匯出的句子不能為空，更新軌道欄位時也一樣。此設定預設為停用，且不會影響對特定選取卡片的更新。

### 更新上一張卡片時，一併更新相同字幕卡片的圖片／音訊 {#update-all-cards-with-the-same-subtitle-text}

啟用後，**更新上一張卡片**挖掘動作也會更新由同一行字幕連續建立的筆記中的音訊與圖片欄位。每則先前的筆記會保留其單字、釋義與自訂欄位。除非同時啟用[句子更新](#update-sentence-for-cards-with-the-same-subtitle-text)，否則其字幕欄位保持不變。比對會忽略句子標記，並允許句子是挖掘字幕上下文的一部分。

搜尋範圍包含過去兩個 Anki 日內新增的筆記，並在第一個不同或缺少句子時停止。必須設定句子欄位，且匯出的句子必須包含文字，不能只有空白或標記。此設定預設為停用，且不會影響對特定選取卡片的更新。

### 錄製本機影片音訊時同時播放聲音 {#play-audio-while-recording-from-local-video}

asbplayer 使用瀏覽器內建的 [MediaRecorder](https://developer.mozilla.org/ja/docs/Web/API/MediaRecorder) API 錄製本機影片檔案的音訊。此設定決定錄音期間是否要播放聲音。

### 將音訊重新編碼為 MP3 {#re-encode-audio-as-mp3}

錄製的音訊預設不會編碼為 `mp3`。啟用此設定會讓音訊重新編碼為 `mp3`。一般來說沒有理由關閉此設定，尤其是想在 iOS 上複習卡片的用戶。

### 音訊開頭留白 {#audio-padding-start}

在目標字幕**之前**多少毫秒開始錄製音訊。

### 音訊結尾留白 {#audio-padding-end}

在目標字幕**之後**多少毫秒停止錄製音訊。

### 畫面擷取格式（僅限網站） {#image-capture-format}

指定挖掘卡片的畫面擷取格式。僅適用於網站上的本機影片檔案，額外選項只有「影片片段」。

### 擷取最大寬度／高度 {#max-capture-dimensions}

截圖的最大寬度／高度（像素）。`0` 表示「不限制」。

### 裁切截圖黑邊 {#trim-black-bars-from-screenshots}

啟用後，會裁切截圖中因寬螢幕黑邊而產生的黑邊。

### 片段開頭／結尾裁切 {#clip-trim-start-end}

指定決定影片片段預設時間範圍時，要從字幕時間區間的開頭與結尾裁掉多少時間。僅在選取影片片段畫面擷取格式時可用。

### 最大片段長度 {#max-clip-length}

指定影片片段的最大長度。僅在選取影片片段畫面擷取格式時可用。

### 截圖延遲 {#screenshot-capture-delay}

目標字幕出現後要等待多久才截圖。

### 上下文顯示範圍（前後句數） {#surrounding-subtitles-count-radius}

**Anki 匯出對話框**底部有一個滑桿，可調整選取的時間區間。滑桿會將前後字幕納入作為額外上下文。此設定會限制這些前後字幕的數量。

### 上下文顯示範圍（前後時長） {#surrounding-subtitles-time-radius}

**Anki 匯出對話框**底部有一個滑桿，可調整選取的時間區間。滑桿會將前後字幕納入作為額外上下文。此設定會限制這些前後字幕與目標字幕之間允許的時間範圍大小。

## <a href={new URL('?view=settings#subtitle-appearance', project.urls.app).href}>字幕外觀</a> {#subtitle-appearance}

### 字幕軌道 {#subtitle-appearance-track}

asbplayer 可以同時載入多個字幕軌道。此下拉選單會選取下方設定要套用的軌道。預設選取「全部」。在選取「全部」時修改任何外觀設定，都會同時修改所有軌道的該設定。當你為某項設定設定特定軌道的值時，該設定會從「全部」頁面消失。

### 字幕預覽 {#subtitle-preview}

預覽並編輯用來展示外觀設定效果的字幕文字。

### 樣式 {#styling}

| 設定                           | 說明                                                                          | CSS 屬性                |
| --------------------------------- | ------------------------------------------------------------------------------------ | --------------------------- |
| 字幕顏色                    | 顏色                                                                                | `color`                     |
| 字幕大小                     | 以 `px` 為單位的大小                                                                         | `font-size`                 |
| 字幕字型粗細           | 字型粗細                                                                       | `font-weight`               |
| 字幕外框顏色            | 外框筆畫的顏色                                                                     | `-webkit-text-stroke-color` |
| 字幕外框粗細        | 外框筆畫的粗細                                                              | `-webkit-text-stroke-width` |
| 字幕陰影顏色             | 陰影的顏色                                                                        | `text-shadow`               |
| 字幕陰影粗細         | 陰影的粗細                                                                        | `text-shadow`               |
| 字幕背景色         | 背景顏色                                                                     | `background-color`          |
| 字幕背景不透明度       | 背景不透明度                                                                   | `background`                |
| 字幕字型           | 字型。授權存取本機字型時會出現可用字型的下拉選單。       | `font-family`               |
| CSS:\<style key\>                 | 透過**新增自訂 CSS**下拉選單新增的任何自訂 CSS 屬性的字串值。 | 自訂屬性             |
| 字幕模糊                     | 為字幕套用模糊效果。懸停時取消模糊。                                | `filter:blur(...)`          |
| 圖片字幕縮放比例 | 縮放以圖片為主的字幕。                                                        | —                           |

### 版面配置 {#layout}

| 設定                              | 說明                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| 字幕位置                   | 將字幕放在影片元素的頂部或底部。        |
| 字幕距底部偏移 | 所有底部字幕軌道與影片元素底部的距離。 |
| 字幕距頂部偏移    | 所有頂部字幕軌道與影片元素頂部的距離。       |
| 字幕寬度                      | 字幕容器的寬度，以 `%` 或像素為單位。                               |

## <a href={new URL('?view=settings#keyboard-shortcuts', project.urls.app).href}>鍵盤快捷鍵</a> {#keyboard-shortcuts}

鍵盤快捷鍵可用來存取 asbplayer 的大多數功能。

### <a href={new URL('?view=settings#subtitle-appearance', project.urls.app).href}>字幕</a>鍵盤快捷鍵 {#subtitles-keyboard-shortcuts}

| 行為                             | 預設快捷鍵 |
| ------------------------------------ | ---------------- |
| 選取要載入的字幕軌道。      | Ctrl + Shift + F |
| 顯示／隱藏字幕                     | ↓                |
| 在影片中顯示／隱藏字幕軌 1     | 1                |
| 在影片中顯示／隱藏字幕軌 2     | 2                |
| 在影片中顯示／隱藏字幕軌 3     | 3                |
| 在 asbplayer 中顯示／隱藏字幕軌 1 | W + 1            |
| 在 asbplayer 中顯示／隱藏字幕軌 2 | W + 2            |
| 在 asbplayer 中顯示／隱藏字幕軌 3 | W + 3            |
| 在 asbplayer 中取消字幕軌 1 的模糊 | B + 1            |
| 在 asbplayer 中取消字幕軌 2 的模糊 | B + 2            |
| 在 asbplayer 中取消字幕軌 3 的模糊 | B + 3            |
| 將底部字幕上移             |                  |
| 將底部字幕下移           |                  |
| 將頂部字幕上移                |                  |
| 將頂部字幕下移              |                  |
| 複製目前字幕               |                  |

### <a href={new URL('?view=settings#mining-settings', project.urls.app).href}>挖掘</a>鍵盤快捷鍵 {#mining-keyboard-shortcuts}

| 行為                                                                             | 預設快捷鍵           |
| ------------------------------------------------------------------------------------ | -------------------------- |
| 挖掘目前字幕                                                                | Ctrl + Shift + Z（網站） |
| 挖掘目前字幕並開啟 Anki 對話框                                           | Ctrl + Shift + X           |
| 用 asbplayer 擷取的截圖、音訊等更新最後建立的 Anki 卡片        | Ctrl + Shift + U           |
| 略過對話框，直接匯出卡片至 Anki。                                               |                            |
| 手動截圖，取代挖掘時自動擷取的畫面 | Ctrl + Shift + V（網站） |
| 即使已載入字幕檔案，仍手動開始／停止錄音。            | Ctrl + Shift + R（網站） |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>播放</a>鍵盤快捷鍵 {#playback-keyboard-shortcuts}

| 行為                        | 預設快捷鍵 |
| ------------------------------- | ---------------- |
| 顯示／隱藏側邊欄               | \`               |
| 播放／暫停                      | Space            |
| 切換自動暫停               | Shift + P        |
| 切換精簡播放       | Shift + O        |
| 切換快轉播放    | Shift + F        |
| 切換重複播放模式              | Shift + R        |
| 切換字幕顯示時機 |                  |
| 循環切換自動暫停恢復模式    |                  |
| 切換到下一個方案   |                  |
| 切換到上一個方案  |                  |
| 切換方案 1                 |                  |
| 切換方案 2                 |                  |
| 切換方案 3                 |                  |
| 切換方案 4                 |                  |
| 切換方案 5                 |                  |
| 切換方案 6                 |                  |
| 切換方案 7                 |                  |
| 切換方案 8                 |                  |
| 切換方案 9                 |                  |
| 切換方案 10                |                  |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>跳轉</a>鍵盤快捷鍵 {#seek-keyboard-shortcuts}

| 行為                                                                  | 預設快捷鍵 |
| ------------------------------------------------------------------------- | ---------------- |
| 向後跳轉（預設 3 秒，[可設定](#seek-interval-seconds)） | A                |
| 向前跳轉（預設 3 秒，[可設定](#seek-interval-seconds)）  | D                |
| 跳至上一句字幕                                                 | ←                |
| 跳至下一句字幕                                                     | →                |
| 跳至目前／上一句字幕開頭                            | ↑                |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>播放速度</a>鍵盤快捷鍵 {#playback-rate-keyboard-shortcuts}

| 行為               | 預設快捷鍵 |
| ---------------------- | ---------------- |
| 提高播放速度 | Ctrl + Shift + ] |
| 降低播放速度 | Ctrl + Shift + [ |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>字幕偏移</a>鍵盤快捷鍵 {#subtitle-offset-keyboard-shortcuts}

| 行為                                                                 | 預設快捷鍵 |
| ------------------------------------------------------------------------ | ---------------- |
| 調整字幕偏移，將上一句字幕對齊目前時間 | Ctrl + ←         |
| 調整字幕偏移，將下一句字幕對齊目前時間     | Ctrl + →         |
| 將字幕偏移調整 +100ms                                         | Ctrl + Shift + ← |
| 將字幕偏移調整 -100ms                                         | Ctrl + Shift + → |
| 重設字幕偏移                                                    | Ctrl + Shift + ↓ |

### <a href={new URL('?view=settings#annotation', project.urls.app).href}>標註</a>鍵盤快捷鍵 {#annotation-keyboard-shortcuts}

| 行為                          | 預設快捷鍵 |
| --------------------------------- | ---------------- |
| 開啟統計                   | Q + S            |
| 跳至下一個詞彙                 | Q + E            |
| 跳至上一個詞彙                 | Q + W            |
| 將懸停詞彙標記為熟練       | Q + 5            |
| 跳至下一個熟練詞彙          |                  |
| 跳至上一個熟練詞彙          |                  |
| 將懸停詞彙標記為未熟練        | Q + 4            |
| 跳至下一個未熟練詞彙           |                  |
| 跳至上一個未熟練詞彙           |                  |
| 將懸停詞彙標記為已掌握    | Q + 3            |
| 跳至下一個已掌握詞彙       |                  |
| 跳至上一個已掌握詞彙       |                  |
| 將懸停詞彙標記為學習中     | Q + 2            |
| 跳至下一個學習中詞彙        |                  |
| 跳至上一個學習中詞彙        |                  |
| 將懸停詞彙標記為未知      | Q + 1            |
| 跳至下一個未知詞彙         |                  |
| 跳至上一個未知詞彙         |                  |
| 將懸停詞彙標記為未收集  | Q + 0            |
| 跳至下一個未收集詞彙     |                  |
| 跳至上一個未收集詞彙     |                  |
| 切換懸停詞彙為已忽略    | Q + I            |
| 跳至下一個已忽略詞彙         |                  |
| 跳至上一個已忽略詞彙         |                  |

### 跳轉間隔（秒） {#seek-interval-seconds}

控制[跳轉鍵盤快捷鍵](#seek-keyboard-shortcuts)使用的間隔。

### 觸發「跳至目前／上一句字幕開頭」後一律播放 {#always-play-on-subtitle-seek}

使用跳至目前／上一句字幕開頭的[跳轉鍵盤快捷鍵](#seek-keyboard-shortcuts)時，不保留目前播放狀態而一律播放。可省下一次按鍵。

### 播放速度調整步長 {#playback-speed-adjust-step}

使用「提高／降低播放速度」[鍵盤快捷鍵](#playback-rate-keyboard-shortcuts)時的增量。

### 擴充功能快捷鍵 {#extension-shortcuts}

安裝瀏覽器擴充功能後，某些挖掘快捷鍵（例如挖掘目前字幕、挖掘目前字幕並開啟 Anki 對話框）會以瀏覽器命令而非一般按鍵事件監聽器實作，因此只能在瀏覽器的擴充功能快捷鍵編輯器中編輯。

- Chrome：`chrome://extensions/shortcuts`
- Firefox：`about:addons` → `管理擴充功能快捷鍵`

## <a href={new URL('?view=settings#annotation', project.urls.app).href}>標註</a> {#annotation}

### 詞彙瀏覽器 {#word-browser}

:::info
只有本機詞彙可以編輯／刪除，外部來源為唯讀，只能透過[同步](#re-build-anki-word-database)更新。
:::

開啟詞彙瀏覽器，你可以在那裡檢視並管理本機詞庫與 Anki 同步詞庫中的所有詞彙。

:::tip
你可以使用語言中的任何書寫系統查詢詞彙（例如日文可用羅馬字／平假名／片假名／漢字）。

還有一些其他常見的體驗改良替換會自動完成，例如 `e -> é` 或 `ss -> ß`。
:::

### 匯入詞彙 {#import-words}

將詞彙匯入 asbplayer 的**本機詞庫**。

匯入的詞彙會被視為本機詞彙，在決定詞彙狀態時優先於外部來源。

匯入對話框支援貼上任意文字（asbplayer 會將其分詞）以及匯入先前匯出的檔案。

:::tip
啟用[**允許直接從字幕收集詞彙**](#enable-word-collection-from-subtitles)後，你可以將滑鼠懸停在詞彙上，並使用[標註鍵盤快捷鍵](#annotation-keyboard-shortcuts)在本機變更其狀態。
:::

### 匯出詞彙 {#export-words}

匯出你的本機詞庫，以便備份、移至其他裝置，或在網站與擴充功能之間共用。

### 重建 Anki 詞庫 {#re-build-anki-word-database}

建立（或重建）來自 Anki 的詞彙狀態資訊本機快取。

:::tip
當軌道已啟用且 Anki 可連線時，快取也會在播放期間自動更新。

除非你的標註設定[受益於 Anki 整合](../common-issues.md#enable-or-disable-annotation-for-a-track)，否則此按鈕會停用。

若要清除軌道的 Anki 詞庫項目，請[依照這些步驟](../common-issues.md#clear-anki-word-database)。
:::

### 重建 WaniKani 詞庫 {#re-build-wanikani-word-database}

建立（或重建）來自 WaniKani 的詞彙資訊本機快取。

:::tip
當軌道已啟用且已設定權杖時，快取也會在播放期間自動更新。

除非你的標註設定[受益於 WaniKani 整合](../common-issues.md#enable-or-disable-annotation-for-a-track)，否則此按鈕會停用。

若要清除軌道的 WaniKani 詞庫項目，請[依照這些步驟](../common-issues.md#clear-wanikani-word-database)。
:::

### 字幕軌道 {#annotation-track}

選取這些標註設定要套用至哪個字幕軌道。

### 依已知詞彙為字幕著色 {#colorize-subtitles-based-on-known-words}

啟用詞彙狀態樣式（未收集／未知／學習中等）。樣式會使用已設定的[**詞彙著色樣式**](#word-color-style)與[**詞彙狀態顏色**](#word-status-colors)。

### 允許直接從字幕收集詞彙 {#enable-word-collection-from-subtitles}

啟用後，可在選取的軌道上標記詞彙狀態並切換**已忽略**。對懸停或鍵盤選取的詞彙使用[標註鍵盤快捷鍵](#annotation-keyboard-shortcuts)，或在[行動裝置](../guides/mobile.md#mobile-overlay)上輕點詞彙並開啟標籤選單。軌道需要可用的 [Yomitan 連線](../guides/annotation.md#setup)。啟用[**依已知詞彙為字幕著色**](#colorize-subtitles-based-on-known-words)時，此功能一律開啟。

著色關閉時，詞彙上方的標籤會在變更儲存後顯示，例如 **未知 → 學習中**。

:::info
鍵盤快捷鍵需要播放器取得焦點。如果沒有作用，請點擊播放器使其取得焦點。快捷鍵會依焦點位置作用於影片或字幕清單（但不同時作用於兩者）。[**懸停時突顯詞彙**](#highlight-words-on-hover)會顯示快捷鍵將作用的詞彙。
:::

### 自動產生統計 {#generate-statistics-automatically}

載入時自動為目前媒體產生統計。這也會啟用統計懸浮層。[開啟統計鍵盤快捷鍵](#annotation-keyboard-shortcuts)位於標註群組中。

### 顯示詞彙讀音 {#display-word-readings}

:::tip
當選取範圍只包含 asbplayer 字幕內容且包含基礎文字時，複製時會略過標註。如果你只選取標註，例如讀音、詞頻排名或釋義，瀏覽器會照常複製它們。
:::

依詞彙狀態與標記在詞彙上方顯示讀音（例如假名注音）。

### 顯示詞頻 {#display-word-frequency}

依狀態與標記在詞彙下方顯示以排名為準的詞頻值（若有）。這有助於優先判斷哪些詞彙值得花時間學習。

:::tip
詞頻資訊需要你的 Yomitan 執行個體至少有一本依排名的詞頻字典。如果詞頻字典未宣告其模式，asbplayer 會嘗試推斷它是否以排名為準並據此使用。

如果一個詞彙有多個詞頻數字可用，會使用最低（最常見）的數字。
:::

### 顯示高低音調（日文） {#display-pitch-accent-japanese}

:::note
若要在假名注音上看到高低音調，必須透過[**顯示詞彙讀音**](#display-word-readings)啟用。
:::

依狀態與標記在假名注音或假名本身顯示高低音調。

:::info
詞彙後方附著助詞的高低音調會依該詞彙的高低音調決定，前提是有可用資料。

通常只有漢字會有假名注音讀音，但啟用此功能後，只要詞彙中至少有一個漢字，所有字元都會加上假名注音讀音。這讓複合詞的高低音調更容易閱讀。
:::

### 顯示詞彙釋義 {#display-word-definitions}

:::tip
當選取範圍只包含 asbplayer 字幕內容且包含基礎文字時，複製時會略過標註。如果你只選取標註，例如讀音、詞頻排名或釋義，瀏覽器會照常複製它們。
:::

控制是否依詞彙狀態與標記為每個詞彙顯示簡短的定義或說明。

### 單字欄位搜尋策略 {#word-field-search-strategy}

控制 asbplayer 如何將字幕詞彙與你的已知詞彙比對。

- **符合已收集原詞**：欄位必須包含字幕中的完全相同表面形式（running -> running）。
- **符合已收集詞元**：你必須已收集該詞元／基礎形式（running -> run）。
- **符合已收集詞元或原詞**：只要詞元或原詞任一相符，就將該詞視為已收集（上述任一種）。
- **符合任意已收集詞形**：只要有相關詞形相符，就將該詞視為已收集（running -> run、ran、runs 等）。

選取**符合已收集詞元**、**符合已收集詞元或原詞**或**符合任意已收集詞形**時，[**跨文字系統比對**](#match-across-language-scripts)會控制詞元比對是否可以跨越同一語言的不同文字系統（例如漢字、平假名、片假名）。

### 卡片選取優先順序 {#card-choice-priority}

如果有多張 Anki 卡片符合某個詞彙，此設定會控制使用哪張卡片來決定詞彙狀態：

- **欄位包含原詞**（若有多張，則退而使用掌握度最高的卡片）
- **欄位包含詞元**（若有多張，則退而使用掌握度最高的卡片）
- **掌握度最高的卡片**
- **掌握度最低的卡片**

### 例句欄位搜尋策略 {#sentence-field-search-strategy}

控制 asbplayer 如何搜尋已設定的[**Anki 例句欄位**](#anki-sentence-fields)，選項與[**單字欄位搜尋策略**](#word-field-search-strategy)相同。

選取**符合已收集詞元**、**符合已收集詞元或原詞**或**符合任意已收集詞形**時，[**跨文字系統比對**](#match-across-language-scripts)會控制詞元比對是否可以跨越同一語言的不同文字系統（例如漢字、平假名、片假名）。

:::tip
由於句子會包含多個詞彙，因而淡化卡片狀態與個別詞彙的關聯性，除非你只有句子卡片，否則最好將此設定保持為**符合已收集原詞**。
:::

### 跨文字系統比對 {#match-across-language-scripts}

控制詞元比對是否可以跨越同一語言的不同文字系統（例如漢字、平假名、片假名）。

```
if true:
  - Kana subtitles can match kanji in collection, could be homophones but text processing can't handle it so we allow it.
  - Kanji subtitles only match with kanji in collection, prevents kana collected matches all kanji homophones.
if false:
  - Never match across scripts, downside is if kanji is collected kana will need to be collected too.
  - Essentially a strict mode where the you need to collect all script forms of a word.
```

### Yomitan API URL {#yomitan-api-url}

Yomitan API 端點的 URL。如果 URL 無法連線或無效，asbplayer 會顯示錯誤。

:::tip
你需要已設定的 [Yomitan](https://yomitan.wiki/) 執行個體與 [yomitan-api](https://github.com/yomidevs/yomitan-api)。
:::

### Yomitan 解析器 {#yomitan-parser}

選取要用來將字幕文字分詞的 Yomitan 解析器：

- **掃描解析器（所有語言）**：Yomitan 的內部解析器，會從你的字典中比對最長的詞彙。
- **MeCab（日文）**：使用 MeCab 解析日文文字。需要將 Yomitan 設定為支援 MeCab，最好至少有一本 UniDic 字典。

### 最大詞長 {#max-word-length}

:::info
此設定僅適用於掃描解析器。
:::

限制 asbplayer 嘗試掃描／分詞以進行標註的最大詞彙長度。

:::tip
設得太低會漏掉較長的詞彙，設得太高可能會造成效能問題。
:::

### Anki 牌組（選填） {#anki-decks}

將 Anki 搜尋限制在選取的牌組。如果留空，asbplayer 會搜尋所有牌組。

### Anki 單字欄位 {#anki-word-fields}

只包含目標詞彙的 Anki 筆記欄位。這是從 Anki 取得已知狀態資訊的建議方式。

### Anki 例句欄位 {#anki-sentence-fields}

包含句子的 Anki 筆記欄位（常用於句子牌組）。如果[**Anki 單字欄位**](#anki-word-fields)中沒有包含目標詞彙的卡片，則會將此欄位作為備援。

### Anki 熟練卡片判定間隔／穩定度（天） {#mature-anki-stability-interval}

控制將 Anki 卡片視為**熟練**的門檻（天數），用於區分較低的掌握度狀態。

- **未收集**：在 Anki 中找不到。
- **未知**：在 Anki 中以 `is:new` 找到。
- **學習中**：在 Anki 中以 `is:learn` 找到。
- **已掌握**：在 Anki 中以 `-is:new -is:learn prop:s<{ceil(cutoff / 2)}` 找到。
- **未熟練**：在 Anki 中以 `-is:new -is:learn prop:s>=${ceil(cutoff / 2)} prop:s<${cutoff}` 找到。
- **熟練**：在 Anki 中以 `-is:new -is:learn prop:s>=${cutoff}` 找到。

:::tip
如果卡片有可用的 FSRS 穩定度（該卡片最後一次複習時已啟用 FSRS），就會使用穩定度而非間隔。

詞彙狀態的詳細資訊請參閱[**詞彙狀態顏色**](#word-status-colors)。
:::

### 將已暫停的 Anki 卡片視為 {#treat-suspended-anki-cards-as}

控制從 Anki 建立詞彙狀態時如何處理**已暫停**卡片：

- **正常**：照原樣使用 Anki 狀態。
- 或選擇特定詞彙狀態（例如**熟練**、**未知**等），強制將已暫停卡片視為該狀態。

:::tip
如果某個詞彙只有部分卡片已暫停，已暫停的卡片會被過濾掉，詞彙狀態會依未暫停的卡片決定。

詞彙狀態的詳細資訊請參閱[**詞彙狀態顏色**](#word-status-colors)。
:::

### WaniKani API 權杖 {#wanikani-api-token}

使用 WaniKani API 權杖從 WaniKani 同步你的已知詞彙。設定方式請依照[標註指南](../guides/annotation.md#setup)中的步驟。

對 asbplayer 而言，我們只使用 `vocabulary` 與 `kana_vocabulary` 詞條類型來決定已知詞彙。狀態會依該詞條所設定的[間隔重複系統](https://docs.api.wanikani.com/20170710/#spaced-repetition-system)之 SRS 階段決定。WaniKani 狀態判定如下：

- **未收集**：在 WaniKani 中找不到。
- **未知**：在 WaniKani 中找到，SRS 階段低於 `Starting stage`。
- **學習中**：在 WaniKani 中找到，SRS 階段等於或高於 `Starting stage` 且低於 `Passing stage`。
- **已掌握**：在 WaniKani 中找到，SRS 階段位於 `Passing stage` 與 `Burning stage` 之間的前半段。
- **未熟練**：在 WaniKani 中找到，SRS 階段位於 `Passing stage` 與 `Burning stage` 之間的後半段。
- **熟練**：在 WaniKani 中找到，SRS 階段等於或高於 `Burning stage`。

:::tip
詞彙狀態的詳細資訊請參閱[**詞彙狀態顏色**](#word-status-colors)。
:::

### 詞彙著色樣式 {#word-color-style}

控制[**依已知詞彙為字幕著色**](#colorize-subtitles-based-on-known-words)時如何為詞彙套用狀態顏色：

- **文字**：變更詞彙的顏色。
- **背景**：變更詞彙背後的顏色。
- **底線**：以狀態顏色為詞彙加上底線。
- **頂線**：以狀態顏色為詞彙加上頂線。
- **外框**：以狀態顏色為詞彙加上外框。

:::tip
使用**外框**時，你可能需要將[**字幕外框粗細**](#subtitle-appearance-track)設為 `0` 以獲得最佳效果。
:::

### 粗細 {#thickness}

控制**底線**、**頂線**與**外框**樣式的粗細（像素）。

### 懸停時突顯詞彙 {#highlight-words-on-hover}

當影片或字幕清單取得焦點時，突顯指標下的詞彙。這會顯示 Yomitan 如何將字幕分割成詞彙。

### 僅在懸停時顯示詞彙顏色 {#only-display-word-color-on-hover}

:::note
此設定僅在啟用[**依已知詞彙為字幕著色**](#colorize-subtitles-based-on-known-words)時適用。
:::

分別為影片與字幕清單選擇：

- **已停用**：照常顯示詞彙顏色。
- **已啟用**：在懸停時顯示整個提示範圍內的詞彙顏色。
- **依詞顯示**：只為懸停或鍵盤選取的詞彙顯示。

現有的標註適用規則仍然適用。

### 僅在懸停時顯示詞彙讀音 {#only-display-word-reading-on-hover}

:::note
此設定僅在啟用[**顯示詞彙讀音**](#display-word-readings)時適用。
:::

分別為影片與字幕清單選擇：

- **已停用**：照常顯示詞彙讀音。
- **已啟用**：在懸停時顯示整個提示範圍內的詞彙讀音。
- **依詞顯示**：只為懸停或鍵盤選取的詞彙顯示。

現有的標註適用規則仍然適用。

### 僅在懸停時顯示詞頻 {#only-display-word-frequency-on-hover}

:::note
此設定僅在啟用[**顯示詞頻**](#display-word-frequency)時適用。
:::

分別為影片與字幕清單選擇：

- **已停用**：照常顯示詞頻。
- **已啟用**：在懸停時顯示整個提示範圍內的詞頻。
- **依詞顯示**：只為懸停或鍵盤選取的詞彙顯示。

現有的標註適用規則仍然適用。

### 僅在懸停時顯示詞彙釋義 {#only-display-word-definitions-on-hover}

:::note
此設定僅在啟用[**顯示詞彙釋義**](#display-word-definitions)時適用。
:::

分別為影片與字幕清單選擇：

- **已停用**：照常顯示詞彙釋義。
- **已啟用**：在懸停時顯示整個提示範圍內的詞彙釋義。
- **依詞顯示**：只為懸停或鍵盤選取的詞彙顯示。

現有的標註適用規則仍然適用。

### 僅在懸停時顯示高低音調 {#only-display-pitch-accent-on-hover}

:::note
此設定僅在啟用[**顯示高低音調（日文）**](#display-pitch-accent-japanese)時適用。
:::

分別為影片與字幕清單選擇：

- **已停用**：照常顯示高低音調。
- **已啟用**：在懸停時顯示整個提示範圍內的高低音調。
- **依詞顯示**：只為懸停或鍵盤選取的詞彙顯示。

現有的標註適用規則仍然適用。

### 詞彙讀音大小 {#word-reading-size}

控制詞彙讀音（假名注音）的大小，以 em 為單位（佔字幕字型的百分比）。

### 詞頻大小 {#word-frequency-size}

控制詞頻的大小，以 em 為單位（佔字幕字型的百分比）。

### 詞彙釋義大小 {#word-definition-size}

控制詞彙釋義的大小，以 em 為單位（佔字幕字型的百分比）。

### 高低音調大小 {#pitch-accent-size}

控制高低音調的大小，以 em 為單位（佔字幕字型的百分比）。

### 詞彙狀態顏色 {#word-status-colors}

每個狀態都有可設定的顏色與透明度，供[**詞彙著色樣式**](#word-color-style)使用，且可個別啟用或停用。

- **未收集**：詞彙不在你的 asbplayer 詞庫中。
- **未知**：詞彙存在但被視為未知。
- **學習中**：詞彙正在學習中。
- **已掌握**：詞彙已從學習階段畢業。
- **未熟練**：詞彙已知，但尚未熟練。
- **熟練**：詞彙已完全掌握（熟練）。

:::tip
你可以依喜好停用狀態樣式，例如停用**熟練**以減少雜亂。

如果你不想區分某些狀態，可以重複使用顏色（例如**已掌握**與**未熟練**）。

Anki 卡片狀態的判定方式請參閱[**Anki 熟練卡片判定間隔／穩定度（天）**](#mature-anki-stability-interval)。
WaniKani 狀態的判定方式請參閱[**WaniKani API 權杖**](#wanikani-api-token)。
:::

## <a href={new URL('?view=settings#playback', project.urls.app).href}>播放</a> {#playback}

### 受播放模式和鍵盤快捷鍵影響的字幕軌道 {#playback-subtitle-tracks}

指定使用[字幕](#subtitles-keyboard-shortcuts)與[跳轉](#seek-keyboard-shortcuts)鍵盤快捷鍵或播放模式時要納入考量的軌道。例如，啟用精簡模式時，要自動略過的空白會視為此選項所指定軌道中沒有字幕的任何時間軸部分。

### 滑鼠懸停於字幕時自動暫停 {#auto-pause-when-mousing-over-subtitles}

滑鼠懸停在字幕上時的自動暫停行為。「啟用並自動恢復」表示滑鼠移離字幕時會自動恢復播放。

### 播放模式 {#playback-modes}

可以使用[播放鍵盤快捷鍵](#playback-keyboard-shortcuts)切換播放模式。

### 播放速度 {#playback-rate}

控制一般媒體播放速度，包括快轉啟用時字幕內使用的速度。新的播放一律以此速度開始。觀看時可以使用[播放速度鍵盤快捷鍵](#playback-rate-keyboard-shortcuts)調整。

### 顯示播放速度通知 {#show-playback-rate-notification}

當播放速度在快轉播放以外變更時顯示通知。

### 自動暫停偏好 {#auto-pause-preference}

啟用自動暫停時，要在字幕開頭、結尾或兩端自動暫停。同時啟用兩端與重複時，會在結尾暫停後再重複，但會略過開頭暫停以避免雙重暫停。

### 重複播放次數偏好 {#repeat-count-preference}

控制每句字幕在播放繼續前重複的次數。值為 `0` 表示無限重複。

### 顯示字幕前重複播放次數 {#repeats-before-showing-subtitles}

在重複區段中，直到重複達此次數前都隱藏字幕。`0` 不增加隱藏，`1` 從第一次重複起取消隱藏。

### 字幕觸發開始與結束偏移 {#subtitle-trigger-start-and-end-offsets}

以毫秒為單位偏移自動暫停與重複使用的字幕開始與結束觸發點。這些偏移會在全域字幕偏移之後套用。開始與結束偏移可以個別設定；正值會較晚觸發播放效果，負值則較早觸發。每個位移後的邊緣都受媒體與相鄰字幕事件邊界限制。如果位移後的開始與結束跨越彼此，它們的時間順序角色會互換。

### 快轉模式最小略過間隔 {#fast-forward-minimum-skip-interval}

當字幕間的空白至少這麼長時，整段空白都會快轉。較短的空白則維持正常播放速度。

### 快轉模式播放速度 {#fast-forward-playback-rate}

啟用快轉模式時要快轉多快。

### 精簡模式最小略過間隔 {#condensed-playback-minimum-skip-interval}

啟用精簡播放時，只有在下一句字幕至少相距這麼多時間時才跳到下一句字幕。

### 字幕間隔觸發開始與結束偏移 {#subtitle-gap-trigger-start-and-end-offsets}

偏移快轉與精簡播放使用的字幕間隔觸發點。間隔開始偏移為非負值，會從字幕結束的時刻將觸發點往後移；間隔結束偏移為非正值，會從下一句字幕之前的時刻將觸發點往前移。每個間隔都受媒體與相鄰字幕事件邊界限制。

### 自動暫停恢復模式 {#auto-pause-resume-mode}

控制自動暫停如何結束。

- **手動**：播放會保持暫停，直到你恢復播放。

- **固定時間**：每次自動暫停都持續相同的設定時間。
  - 控制[固定暫停時間](#fixed-pause-duration)與[自動暫停後恢復延遲](#resume-delay-after-auto-pause)。

- **依字幕長度**：暫停時間會依字幕的字元數計算。只會計算可跳轉軌道上的字幕，因此與目標語言一起載入的翻譯軌道不會延長暫停時間。
  - 控制[最短暫停時間](#minimum-pause-duration)、[最長暫停時間](#maximum-pause-duration)、[每字元暫停時間](#pause-time-per-character)與[自動暫停後恢復延遲](#resume-delay-after-auto-pause)。

### 固定暫停時間 {#fixed-pause-duration}

在**固定時間**模式下自動暫停持續的時間。

### 最短暫停時間 {#minimum-pause-duration}

**依字幕長度**模式下允許的最短暫停時間，無論字幕的字元數為何。

### 最長暫停時間 {#maximum-pause-duration}

**依字幕長度**模式下允許的最長暫停時間。值為 `0` 表示沒有上限。非零的最大值不得低於最短暫停時間。

### 每字元暫停時間 {#pause-time-per-character}

**依字幕長度**模式下為每個字元指定的毫秒數。字元數乘以這個值後會限制在最短與最長暫停時間之間。

### 自動暫停後恢復延遲 {#resume-delay-after-auto-pause}

在**固定時間**與**依字幕長度**模式下，自動暫停分為兩個階段：字幕會先顯示設定的暫停時間，接著隱藏，同時播放保持暫停直到恢復延遲結束。此設定控制第二階段的長度。

### 顯示字幕 {#show-subtitles}

- **隨時間軸正常顯示**：字幕會在其時間範圍內顯示。

- **暫停時**：字幕只在時間已到且播放暫停時顯示。

- **手動暫停時**：字幕只在時間已到且播放為手動暫停時顯示。

## <a href={new URL('?view=settings#playback', project.urls.app).href}>播放 > 標註</a> {#playback-annotation}

這些設定會使用選取字幕軌道的[標註](#annotation)詞彙狀態、標記與詞頻。自動暫停、精簡、快轉與重複規則會在各自的播放模式開啟時生效。**無詞彙篩選**表示該軌道未選取任何狀態或標記。規則依軌道套用：可跳轉軌道若未為某個模式選取狀態或標記，該模式對它仍會維持一般行為，即使它與有規則的軌道一起播放也一樣。

### 字幕軌道 {#playback-annotation-track}

選取正在編輯其標註播放設定的字幕軌道。選取的軌道會與標註分頁共用。

### 暫停時選取第一個符合的詞彙 {#select-first-matching-word-on-pause}

每當播放暫停時（包括手動暫停），以及暫停狀態下跳轉後，選取第一個符合任何所選狀態或標記的詞彙。將選取範圍留空即可停用此行為。選取會發生在影片播放器，或在未載入／未連線影片時發生在字幕播放器。

當[以標註為依據的自動暫停規則](#auto-pause-subtitles-containing-these-words)造成暫停時，會改為選取符合該規則的詞彙。此下拉選單仍控制手動暫停時的選取。

下方每個詞彙規則都有自己的狀態與標記選取、詞數限制與詞頻限制。詞彙必須具有所選的狀態或標記，並同時符合兩項限制。

### 字幕包含這些詞彙時自動暫停 {#auto-pause-subtitles-containing-these-words}

開啟自動暫停模式時，只在包含符合詞彙的字幕上暫停，並選取第一個符合的詞彙。自動暫停時此設定優先於[**暫停時選取第一個符合的詞彙**](#select-first-matching-word-on-pause)；該下拉選單仍適用於手動暫停。

### 字幕包含這些詞彙時重複播放 {#repeat-subtitles-containing-these-words}

開啟重複模式時，只重複包含符合詞彙的字幕。

### 精簡模式下播放包含這些詞彙的字幕 {#play-subtitles-containing-these-words-in-condensed-mode}

開啟精簡模式時，將包含符合詞彙的字幕保留在精簡時間軸中。其他字幕則快速跳過。

### 快轉模式下，包含這些詞彙的字幕以正常速度播放 {#play-subtitles-containing-these-words-at-normal-speed-in-fast-forward-mode}

開啟快轉模式時，以正常播放速度播放包含符合詞彙的字幕。其他字幕則快轉通過。

### 依理解度調整快轉速度 {#adjust-fast-forward-rate-by-comprehension}

快轉模式開啟時，使用句子理解度分數在字幕內選擇速度。

等於或低於[**最低理解度**](#minimum-comprehension)時使用正常播放速度；達到 100% 時使用設定的快轉速度。兩點之間的速度會依比例插值。

在受理解度控制的字幕中變更速度會變更設定的快轉速度，然後依理解度重新計算套用速度。即使理解度讓字幕保持正常速度也適用。鍵盤快捷鍵與播放器速度控制項也使用相同行為；正常速度不會改變。

### 最低理解度 {#minimum-comprehension}

設定開始加速的百分比（0–99%，預設 60%）。

### 播放時顯示這些詞彙 {#show-these-words-during-playback}

選取應保持可見其詞彙的狀態與標記。

### 當被隱藏詞彙達到此比例時，隱藏整句字幕 {#whole-subtitle-hidden-percentage}

當字幕中將被顯示規則隱藏的詞彙達到此百分比時，隱藏整句字幕。例如在 **80%** 時，如果五個詞彙的字幕中有四個會被隱藏，整句字幕都會被隱藏，包括被選取要顯示的那個詞彙。標點與其他非字母字元不計入。

### 個別隱藏不符合的詞彙 {#hide-non-matching-words-individually}

啟用後，不符合顯示規則的詞彙會在字幕低於整句隱藏門檻時個別隱藏。停用時，字幕會保持完全可見，直到達到門檻。

### 每個選取類別的最少詞數 {#minimum-words-per-selected-category}

每個選取類別（例如**未收集**或**已忽略**）會在一句字幕中分開計數。如果數量低於此限制，該類別的詞彙不會觸發規則。`0` 會停用限制。

### 每個選取類別的最多詞數 {#maximum-words-per-selected-category}

每個選取類別（例如**未收集**或**已忽略**）會在一句字幕中分開計數。如果數量超過此限制，該類別的詞彙不會觸發規則。`0` 會停用限制。

### 詞頻不低於 {#only-when-word-frequency-is-at-least}

符合的詞彙詞頻必須等於或高於此值。缺少詞頻時以 `1` 計算。`0` 會停用限制。

### 詞頻不高於 {#only-when-word-frequency-is-at-most}

符合的詞彙詞頻必須等於或低於此值。缺少詞頻時以 `1` 計算。`0` 會停用限制。

## <a href={new URL('?view=settings#streaming-video', project.urls.app).href}>串流影片</a>（僅限擴充功能） {#streaming-video}

串流影片設定僅在安裝瀏覽器擴充功能時可用。

### 載入字幕時，於新分頁開啟字幕清單 {#open-subtitle-list-in-tab}

每當字幕載入至影片元素時，在新分頁開啟網站並將已載入的字幕與網站同步。

### 應用程式 URL {#app-url}

決定擴充功能從哪裡取得部分設定，以及將字幕同步至在新分頁執行的網站時要開啟什麼 URL。基本上就是網站 URL。

### 啟用控制懸浮層 {#enable-controls-overlay}

在已載入字幕的影片元素上顯示懸浮介面。

### 顯示字幕 {#display-subtitles}

在影片元素上顯示已載入的字幕。

### 挖掘時錄製音訊 {#record-audio-when-mining}

挖掘字幕時，錄製字幕涵蓋的音訊以供記憶卡片使用。

### 挖掘時截圖 {#take-screenshot-when-mining}

挖掘字幕時，擷取截圖以供記憶卡片使用。

### 純淨截圖（隱藏頁面遮擋元素） {#clean-screenshot-when-mining}

挖掘字幕並啟用截圖時，在截圖前移除影片元素上方任何 HTML 元素，讓截圖保持「純淨」。

### 挖掘時裁切截圖 {#crop-screenshot-when-mining}

挖掘字幕時，將截圖裁切至影片元素。

### 畫面擷取格式 {#streaming-image-capture-format}

指定從串流影片挖掘卡片的畫面擷取格式。額外選項是「動態 WebP」，會在字幕時間區間內（包括音訊前後留白）擷取分頁中播放的影片，並儲存為動態圖片，而非單張截圖。

動態 WebP 僅在啟用[挖掘時錄製音訊](#record-audio-when-mining)時使用，否則會照常截圖。它適用於所有會錄製媒體的挖掘方式，包括使用錄音快捷鍵開始與停止的手動錄音；手動錄音會擷取到停止錄音的那一刻為止（最多 30 秒）。同一時間只能錄製一次。Firefox 不支援動態 WebP，受 DRM 保護的影片也無法擷取。擷取片段期間分頁必須保持可見，因為 Chrome 會停止轉譯隱藏的分頁。

### 動態圖片影格率 (FPS) {#animated-image-fps}

動態 WebP 圖片每秒要擷取的畫格數。較長的片段會自動使用較少畫格以保持卡片小巧。僅在選取動態 WebP 畫面擷取格式時可用。

### 動態圖片品質 {#animated-image-quality}

動態 WebP 圖片每個畫格的品質，範圍從 `0.1` 到 `1`。越高畫質越好，但檔案也越大。僅在選取動態 WebP 畫面擷取格式時可用。

### 允許拖放字幕檔案 {#allow-subtitle-file-drag-and-drop}

允許將字幕檔案拖放至影片元素中。

### 自動載入偵測到的字幕 {#auto-load-detected-subtitles}

如果目前網站支援字幕自動偵測，就自動載入字幕。如果偵測到多個軌道，會載入偏好語言的軌道。偏好語言是上次勾選「記住此網站的軌道選擇」時載入的語言。

### 自動載入字幕失敗時提示 {#prompt-on-subtitle-autoload-failure}

當自動載入字幕失敗時，在嘗試載入偵測到的字幕前先提示。

## <a href={new URL('?view=settings#streaming-video', project.urls.app).href}>串流影片 > 頁面</a> {#pages}

針對 YouTube、Netflix 等頁面專屬整合的設定。asbplayer 已為每個頁面預先設定預設值。頁面區段可修改這些預設值，包括附加網域、路徑／雜湊正規表示式、偏好或忽略的影片 CSS 選擇器、Shadow DOM 影片搜尋、空白 `src` 綁定、將影片 `src` 變更視為新影片，以及自動同步篩選條件。

### 機器翻譯的目標語言代碼（僅限 YouTube） {#youtube-translation-languages}

指定 YouTube 機器翻譯要使用的目標語言。在此指定語言時，字幕軌道選擇器中會為每個目標語言顯示額外的軌道。

### 所有其他網站 {#all-other-sites}

可依網域（例如 `example.com` 或 `localhost:8080`）設定沒有內建整合的網站。對每個網域，你可以啟用通用或強力的字幕偵測、設定字幕同步篩選條件（路徑／雜湊正規表示式與自動載入），以及控制影片偵測選項，例如 Shadow DOM 搜尋、`src` 為空的影片、將 `src` 變更視為新影片，以及偏好或忽略的影片 CSS 選擇器。有內建整合的網站一律優先，並會在獨立的項目中設定，而非此區段。

## <a href={new URL('?view=settings#misc-settings', project.urls.app).href}>雜項</a> {#misc}

### 匯入／匯出設定 {#import-export-settings}

以 `json` 檔案匯入或匯出設定。

### 佈景主題 {#theme}

以淺色或深色佈景主題顯示整個 asbplayer。

### 語言 {#language}

顯示介面使用的語言。

注意：並非每種 asbplayer 支援的語言都已翻譯所有字串。未在地化的字串會以英文顯示。歡迎在 [Crowdin 專案](https://crowdin.com/project/asbplayer)協助翻譯。

### 自動最大化本機影片 {#auto-maximize-local-video}

開啟字幕面板時自動最大化本機影片。

### 在字幕清單中顯示挖掘按鈕 {#show-mining-button-in-subtitle-list}

啟用後，會在字幕清單中每句字幕旁顯示挖掘按鈕。

### 字幕清單時間戳記 {#subtitle-list-timestamps}

控制字幕清單中時間戳記的顯示方式。

- **隱藏**：不顯示。
- **開始時間**：只顯示字幕的開始時間。
- **開始與結束時間**：同時顯示字幕的開始與結束時間。

### 記住字幕偏移 {#remember-subtitle-offset}

啟用後，時間偏移會「固定保留」。載入字幕時會使用上次使用的偏移。

### 記住上次播放速度 {#remember-last-playback-rate}

當影片上的速度變更時更新播放速度設定。停用時，播放仍會以設定的播放速度開始，但觀看時所做的變更只會暫時保留。

### 記住上次的播放模式 {#remember-last-playback-modes}

再次載入播放時還原上次啟用的播放模式。停用時，播放會以正常模式開始。

### 自動複製目前字幕至剪貼簿 {#auto-copy-current-subtitle-to-clipboard}

字幕出現在畫面上時自動複製到剪貼簿。適合將字幕傳送至可監視剪貼簿的應用程式。

### 允許自動複製的字幕軌 {#subtitle-tracks-eligible-for-auto-copy}

指定啟用[自動複製目前字幕至剪貼簿](#auto-copy-current-subtitle-to-clipboard)設定時，要自動複製哪些軌道。

### 顯示預覽縮圖 {#show-preview-thumbnails}

在字幕清單中顯示預覽縮圖。

### 字幕顯示在縮圖上方 {#subtitle-above-thumbnail}

在字幕清單中將字幕顯示在預覽縮圖上方。

### 字幕正規表示式篩選器 {#subtitle-regex-filter}

符合此正規表示式的子字串會被[字幕正規表示式篩選取代文字](#subtitle-regex-filter-text-replacement)的值取代

### 字幕正規表示式篩選取代文字 {#subtitle-regex-filter-text-replacement}

符合上述正規表示式的子字串會以此設定的值取代。如果留空，符合的子字串只會被移除。

### 字幕 HTML {#subtitle-html}

如何處理字幕檔案中出現的 HTML。

| 設定 | 行為 |
| --- | --- |
| 移除 | 從字幕文字中移除 HTML 標籤（預設） |
| 算繪 | 算繪字幕文字中出現的 HTML 標籤 |

### 偵測並顯示注音（Ruby） {#detect-and-display-ruby}

啟用後，asbplayer 會自動偵測 Netflix 風格的詞彙讀音，並使用 `ruby` 標籤以樣式化方式顯示。Netflix 風格的讀音經常出現在日文字幕中，形式為 `花子（はなこ）`，即在詞彙後方加上括號中的讀音。

### 啟用 WebSocket 用戶端 {#enable-websocket-client}

啟用 WebSocket 用戶端。允許使用 WebSocket 介面控制 asbplayer。

### WebSocket 伺服器 URL {#websocket-server-url}

啟用 WebSocket 用戶端時要連線的 WebSocket 伺服器 URL。通常是本機執行的[預先封裝 WebSocket 伺服器](../guides/web-socket-server.md)執行個體。

### 挖掘紀錄儲存上限 {#mining-history-storage-limit}

限制挖掘紀錄中可儲存的卡片數量。

### 分頁名稱 {#name-of-the-tab}

應用程式分頁要使用的名稱。

## 設定檔 {#profiles}

設定檔是一組完全不同的設定值。使用中的設定檔可以從設定介面或**載入字幕**與 **Anki 匯出**對話框變更。
