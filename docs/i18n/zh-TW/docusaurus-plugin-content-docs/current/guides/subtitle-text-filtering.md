---
sidebar_position: 3
---

import project from '@site/src/project';

import CodeBlock from '@theme/CodeBlock'; // Empty fenced code blocks lose their title and copy button; CodeBlock preserves both.

# 字幕文字篩選 {#subtitle-text-filtering}

如果你想篩選字幕文字中的特定內容，其中一種方式是使用正規表示式（regex）。asbplayer 可以比對符合指定正規表示式模式的所有字串序列並移除相符內容。

## 設定正規表示式篩選器 {#configure-the-regex-filter}

在 asbplayer 設定的<a href={new URL('?view=settings#misc-settings', project.urls.app).href}>雜項</a>區段中，找到「字幕正規表示式篩選器」文字方塊。輸入適當的正規表示式以篩選想要的內容。
你也可以在「字幕正規表示式篩選取代文字」文字方塊中輸入字串，類似地取代篩選內容。留空則只會移除內容。

### 移除說話者名稱 {#remove-speaker-names}

移除用括號包住、用來表示說話者的名稱（例如「**（山田）**　元気ですか？」）

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
([\(（]([^\(\)（）]|(([\(（][^\(\)（）]+[\)）])))+[\)）])
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 保留日文讀音 {#preserve-japanese-readings}

移除括號中的名稱或說明，同時保留緊接在日文文字後的日文讀音。例如，`（山田）漢字(かんじ)を読む。` 會變成 `漢字(かんじ)を読む。`。當 `(かんじ)` 與 `（かんじ）` 緊接在正規表示式中所示漢字、平假名或片假名範圍的字元後方時，兩者都會被保留。

這是一種啟發式方法：它也會保留緊接在日文文字後的說明，例如 `こんにちは（笑）`，並移除與基礎文字相隔一個空格的讀音。它不處理巢狀括號。請將「字幕正規表示式篩選取代文字」留空。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
(?<![一-龯ぁ-ゟ゠-ヿ])[\(（][^\)）]*[\)）]
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 合併字幕行 {#merge-subtitle-lines}

有些字幕會分成好幾行，這個正規表示式會強制將它們合併成一行。若要讓此篩選器運作，你也必須在「字幕正規表示式篩選取代文字」欄位放入 `$1 $2`。

將此模式與其他模式組合時，請把它放在最後，讓更特定的替代模式能先在同一位置符合。替代模式不會作為獨立的篩選回合執行。每次符合都使用相同的取代文字，而在其他替代模式中加入擷取群組會改變 `$1 $2` 所需的編號。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
(.*)\n+(?!-)(.*)
```

```text title="Subtitle regex filter text replacement"
$1 $2
```

</details>

### 移除換行符號 {#remove-newlines}

移除所有換行字元而不插入空格。例如，包含 `こんにちは` 與 `世界` 的兩行會變成 `こんにちは世界`。請將「字幕正規表示式篩選取代文字」留空。若要在行與行之間插入空格，請改用[合併字幕行範例](#merge-subtitle-lines)。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
\n
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 移除方括號中的說明 {#remove-bracketed-descriptions}

移除用方括號包住、表示正在播放的聲音或音樂的說明（例如「**\[PLAYFUL MUSIC]**」或「**\-[GASPS]**」）

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
-?\[.*\]
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 移除全大寫說明 {#remove-uppercase-descriptions}

作為上述方法的替代方案，篩選以大寫字母書寫但沒有方括號的說明（例如「**PLAYFUL MUSIC**」）。如果你的語言有額外的變音符號字母，歡迎將它們加入此清單。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
^[\-\(\)\.\s\p{Lu}]+$
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 移除音樂符號 {#remove-music-symbols}

移除單獨出現、任何表示播放音樂的符號組合（例如 `♪♬♪`）

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
[♪♬#～〜]+
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 移除音效提示 {#remove-sound-effect-cues}

移除完全由方括號說明或音樂符號組成的字幕提示，例如 `[THUNDER RUMBLING]`、`-[GASPS]` 或 `♪♬♪`。`^` 與 `$` 錨點要求整個字幕文字都符合，因此 `Hello [GASPS]` 或 `♪ Hello ♪` 這類對話會被保留。請將「字幕正規表示式篩選取代文字」留空。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
^-?\[.+\]$|^[♪♬#～〜]+$
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 移除由左至右標記 {#remove-left-to-right-marks}

移除 U+200E，即不可見的由左至右標記（LRM）。例如，包含 `Hello`、一個 LRM 與 `world` 的文字會變成 `Helloworld`。在正規表示式欄位輸入常值跳脫字元 `\u200E`，並將「字幕正規表示式篩選取代文字」留空。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
\u200E
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 移除雙向控制字元 {#remove-bidi-controls}

移除所有 Unicode 雙向控制字元，包括由左至右標記（U+200E）、由右至左標記（U+200F），以及嵌入、覆寫與隔離控制字元。請將「字幕正規表示式篩選取代文字」留空。這些字元會影響由右至左或混合方向文字的顯示順序，因此僅在你想要移除它們時使用此篩選器。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
\p{Bidi_Control}
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 組合正規表示式 {#combining-regexes}

正規表示式可以使用 `|` 字元組合（中間不需要空格）。例如，如果你想使用上述清單中的兩個正規表示式，可以使用 `-?\[.*\]|[♪♬#～〜]+`。你可以用這種方式任意組合正規表示式。

### 移除括號文字與換行符號 {#remove-parenthesized-text-and-newlines}

若要同時移除括號文字與所有換行符號，請使用：

請將「字幕正規表示式篩選取代文字」留空。例如，`（山田）こんにちは` 後接一個換行符號與 `世界`，會變成 `こんにちは世界`。這會移除 ASCII 與全形括號及其內容（包括日文讀音），並在不插入空格的情況下合併行。它不處理巢狀括號；遇到巢狀括號時請使用[說話者名稱範例](#remove-speaker-names)。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
[\(（][^\)）]*[\)）]|\n
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

### 組合所有移除篩選器 {#combine-all-removal-filters}

若要同時移除雙向控制字元、括號中的說話者名稱（包括巢狀括號）、方括號中的說明與音樂符號，請使用：

請將「字幕正規表示式篩選取代文字」留空。這會組合上述移除範例，並在不插入空格的情況下合併行。它也會移除日文讀音；如果想保留讀音，請使用[保留讀音的範例](#preserve-japanese-readings)。

<details>
<summary>使用此篩選器</summary>

```text title="Subtitle regex filter"
\p{Bidi_Control}|([\(（]([^\(\)（）]|(([\(（][^\(\)（）]+[\)）])))+[\)）])|-?\[.*\]|[♪♬#～〜]+|\n
```

<CodeBlock language="text" title="Subtitle regex filter text replacement">
  {''}
</CodeBlock>

</details>

## 不可見字元與空白字幕 {#invisible-characters}

表面上看來空白的字幕可能包含不可見字元，例如 LRM。asbplayer 會在解析與篩選後，捨棄只包含空白、控制字元或預設可忽略 Unicode 字元的文字提示。有意義文字中的方向標記會保留，除非你的正規表示式明確移除它們。

提示開頭或結尾的不可見字元可能會使 `^\[.+\]$` 這類錨定模式無法符合。如果模式不符合，asbplayer 會在移除前後空白與不可見控制字元後重試，但只有在重試後仍沒有有意義文字時才會捨棄該提示。例如，`[THUNDER]` 後接一個 LRM 會以此模式與空取代文字移除。如果取代後仍會包含有意義文字，重試會保留原始提示。

將錨定模式與雙向字元移除替代模式組合時，請記得取代只在一個回合中進行。例如，`^\[.+\]$|\u200E` 套用至後接一個 LRM 的 `[THUNDER]` 時，會移除 LRM，但不會在之後重試方括號說明。若要在同一回合移除兩者，請使用未錨定的 `\[.+\]|\p{Bidi_Control}` 與空取代文字。這樣也會移除對話中的方括號說明。

## 學習 {#learn}

在 [Regex Learn - Playground](https://regexlearn.com/playground) 學習如何撰寫與測試自訂正規表示式。
