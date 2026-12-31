---
sidebar_position: 2
---

import project, { ankiConnectUrl, appOrigin } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import SpotlightScreenshot from '@site/src/components/SpotlightScreenshot';
import miningPlayerSpotlight from '@site/src/generated/mining-player-spotlight.json';

# 挖掘字幕 {#mining-subtitles}

**句子挖掘**是指從句子製作記憶卡片的行為。asbplayer 讓你結合影片、音訊與字幕，將它們整合成一張高品質的句子記憶卡片。asbplayer 可與熱門記憶卡片應用程式 **Anki** 整合。

## 設定 Anki {#setup-anki}

1. 安裝 [Anki](https://apps.ankiweb.net/)。
2. 為 Anki 新增 [AnkiConnect](https://ankiweb.net/shared/info/2055492159)。
3. 如果從影片檔案挖掘，請在 AnkiConnect 設定的 `webCorsOriginList` 中新增 <code>{appOrigin}</code>：

   <CodeBlock language="json">{JSON.stringify({
     webCorsOriginList: ['http://localhost', appOrigin],
   }, null, 2)}</CodeBlock>

   :::warning
   AnkiConnect 的設定使用 JSON 格式：`webCorsOriginList` 中的每個項目除了最後一個以外都必須以逗號（`,`）結尾，且最後一個項目不得有逗號。
   :::

4. 新增一個**牌組**。
5. 新增一個**筆記類型**。
   建議你建立自己的筆記類型，或使用現成的筆記類型。但如果你想快速開始，可以依照下列步驟建立基本的筆記類型：
   1. 點擊工具 → 管理筆記類型。
   2. 新增一個「基本」筆記類型。
   3. 設定**欄位**：
      - Sentence
      - Word
      - Definition
      - Image
      - Audio
      - Source
      - URL
   4. 設定**卡片**：
      - 正面：
        ```
        {{Sentence}}
        ```
      - 背面：
        ```
        {{FrontSide}}
        <hr id=answer>
        {{Definition}}
        <p/>
        <div class="image">
        {{Image}}
        </div>
        <p/>
        {{Audio}}
        <p/>
        {{Source}}
        <p/>
        {{URL}}
        ```

## 設定 asbplayer {#configure-asbplayer}

1. 開啟 <a href={new URL('?view=settings', project.urls.app).href}>asbplayer 的設定</a>。
2. 將 [**AnkiConnect URL**](../reference/settings.md#ankiconnect-url) 設為與 AnkiConnect 設定中的 `webBindAddress` 和 `webBindPort` 一致（預設為 <code>{ankiConnectUrl}</code>），如果設定了 `apiKey`，也請設定 [**AnkiConnect API 金鑰**](../reference/settings.md#ankiconnect-api-key)。
3. 選取你剛剛建立的**牌組**與**筆記類型**。
4. 為**句子**、**釋義**、**單字**、**音訊**、**圖片**、**來源**與 **URL** 欄位，分別選取筆記類型中對應的欄位。

## 安裝字典應用程式 {#install-a-dictionary-app}

asbplayer 沒有內建字典。我們建議安裝字典應用程式，以方便填入卡片的**釋義**欄位。以下是幾個常見的選擇：

- [Yomitan](https://yomitan.wiki/) 是一款瀏覽器擴充功能，讓你將滑鼠懸停在詞彙上即可查詞。它原本是為日文設計，現在也開始支援其他語言。
- [VocabSieve](https://docs.freelanguagetools.org/) 是一款獨立的語言學習應用程式，支援歐洲語言。

## 挖掘字幕 {#mine-subtitles}

1. 為任何影片來源[載入字幕](./loading-subtitles.md)。
2. 點擊**挖掘字幕** <NoteAddIcon /> 按鈕。

<div style={{ marginBottom: 24 }}>
    <SpotlightScreenshot
        src="/img/generated/mining-player.png"
        alt="處於劇院模式的 asbplayer 播放器，其中一行字幕的挖掘按鈕被突顯"
        width={640}
        spotlight={miningPlayerSpotlight}
    />
</div>

3. 填寫出現的對話框並點擊**匯出**。

<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
    <Screenshot
        src="/img/generated/mining-dialog.png"
        alt="Anki 匯出對話框，顯示挖掘的句子、釋義、圖片縮圖與音訊"
        width={400}
    />
    <div style={{ position: 'relative', display: 'inline-block' }}>
        <Screenshot
            src="/img/generated/anki-card.png"
            alt="產生的 Anki 卡片，顯示句子、釋義、圖片、音訊、來源與 URL"
            width={400}
        />
        <img
            src="/img/anki-logo.svg"
            alt="Anki"
            height={28}
            style={{
                position: 'absolute',
                top: -10,
                left: -10,
                padding: 3,
                background: '#ffffff',
                borderRadius: 8,
                boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
            }}
        />
    </div>
</div>
