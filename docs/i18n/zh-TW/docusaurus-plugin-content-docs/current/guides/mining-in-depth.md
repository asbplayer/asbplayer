---
sidebar_position: 3
---

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import AnkiDialogMap from '@site/src/components/AnkiDialogMap';
import ImageIcon from '@site/src/components/ImageIcon';

# 深入挖掘 {#mining-in-depth}

使用 asbplayer 時，可以依照你的需求與偏好，透過各種方式進行句子挖掘。

## 開啟 Anki 匯出對話框 {#opening-the-anki-export-dialog}

開啟 **Anki 匯出對話框**的方式有好幾種：

1. **側邊欄**或網站上**字幕清單**中的**挖掘字幕** <NoteAddIcon /> 按鈕。

    <Screenshot
        src="/img/generated/panel-subtitle-list.png"
        alt="側邊欄清單中的一行字幕，其挖掘字幕按鈕處於懸停狀態"
        width={400}
        style={{ marginTop: 8 }}
    />

2. 串流影片或行動版網站上**懸浮介面**中的**挖掘字幕** <NoteAddIcon /> 按鈕。

    <Screenshot
        src="/img/generated/overlay-mine-button.png"
        alt="影片懸浮介面，其中挖掘字幕按鈕處於懸停狀態"
        width={434}
        style={{ marginTop: 8 }}
    />

3. **挖掘目前字幕並開啟 Anki 對話框**的[挖掘鍵盤快捷鍵](../reference/settings.md#mining-keyboard-shortcuts) - 預設為 `Ctrl + Shift + X`。
4. 在串流影片上按右鍵 → asbplayer → **挖掘字幕**。

    <Screenshot
        src="/img/asbplayer-right-click-mine.png"
        alt="asbplayer 擴充功能的右鍵選單，已選取「挖掘字幕」指令。"
        width={434}
        style={{ marginTop: 8 }}
    />

:::info
方法 #1 與 #2 只有在[挖掘按鈕預設操作](../reference/settings#mining-button-default-action)設為「顯示 Anki 對話框」時才會開啟對話框。
:::

:::info
載入*空白*字幕軌道且啟用錄音時，上述所有動作第一次觸發會開始錄音，第二次觸發則會開啟 Anki 對話框。
:::

## 調整卡片 {#adjusting-cards}

匯出前，可以在對話框中調整卡片。選取下方對話框中的區塊以跳至對應說明。

<AnkiDialogMap />

### 選取的時間範圍 {#selected-time-range}

對話框底部的**滑桿**可用於變更選取的時間範圍。

- 如果尚未手動編輯，**句子欄位**會自動更新以符合選取的時間範圍。
- 對於本機檔案，音訊片段也會自動更新。
- 對於串流影片，可以使用選取的時間範圍重新錄製音訊片段。

### 音訊欄位 {#audio-field}

**音訊欄位**會顯示錄製的音訊片段，並提供三個動作按鈕：

- **播放／暫停** — 直接在對話框中預覽音訊片段。
- **重新錄音** — 使用目前選取的時間範圍重新錄製音訊（僅限串流影片；當可用的重新錄音回呼函式存在時顯示）。
- **下載** — 將音訊片段作為檔案下載至你的裝置。

### 文字欄位 {#text-fields}

任何文字欄位 — 句子、釋義、單字、自訂欄位、來源、URL、標籤 — 都可以編輯。通常會使用獨立的字典應用程式填入釋義欄位。

### 圖片欄位 {#image-field}

對於本機檔案，點擊**圖片欄位**上的**預覽按鈕** <ImageIcon /> 可以變更擷取截圖的影片時間點。

## 匯出卡片 {#exporting-cards}

使用對話框底部的按鈕匯出卡片。匯出方式分為三種：

1. **匯出**：直接使用對話框內容匯出卡片。
2. **更新上一張卡片**：使用對話框內容更新 Anki 牌組中的上一張卡片。
3. **在 Anki 中開啟**：開啟 Anki 的製卡工具，並預先填入對話框內容。

## 無對話框挖掘流程 {#dialog-less-mining-flows}

當 asbplayer 與同樣整合 Anki 的字典應用程式搭配使用時，可以實現同時包含詞彙釋義並完全跳過 Anki 對話框的無對話框挖掘流程。目前最受歡迎、具備此功能的字典應用程式是 [Yomitan](https://yomitan.wiki/)。

### 更新上一張卡片 {#update-last-card}

搭配 Yomitan 的無對話框挖掘流程如下：

1. 使用 Yomitan 在字幕中突顯你想挖掘的詞彙。
2. 使用 Yomitan 的製卡按鈕建立卡片。
3. 立即使用 asbplayer 的**更新上一張卡片**[挖掘鍵盤快捷鍵](../reference/settings.md#mining-keyboard-shortcuts) - `Ctrl + Shift + U` - 以 asbplayer 提供的內容更新卡片。

此流程的缺點是跳過對話框也等於失去修改卡片的機會。不過，有幾種變通方式：

- 最後一步不直接更新上一張卡片，而改用 `Ctrl + Shift + X` 開啟對話框、調整卡片，然後在對話框介面中**更新上一張卡片**。這樣仍然會經過對話框，但能保有 Yomitan 自動提供詞彙釋義的好處。
- 建立卡片*之後*，隨時可以使用**手動截圖**[挖掘鍵盤快捷鍵](../reference/settings.md#mining-keyboard-shortcuts) - 預設為 `Ctrl + Shift + V` - 開啟 **Anki 匯出對話框**。

### 一鍵挖掘 {#one-click}

請參閱[一鍵挖掘](./one-click-mining.md)指南。
