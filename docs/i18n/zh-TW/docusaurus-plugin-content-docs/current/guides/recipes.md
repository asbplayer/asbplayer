---
sidebar_position: 1.5
title: 方案
---

import project from '@site/src/project';

import RecipePreset, { dialogueFocusRecipe, gapFastForwardRecipe } from '@site/src/components/RecipePreset';

export const nonAnnotationPlaybackSettings = {
  dictionaryTracks: Array.from({ length: 3 }, () => ({
    dictionaryPlaybackConfig: Object.fromEntries(
      ['autoPause', 'repeat', 'condensed', 'fastForward', 'wordVisibility'].map((feature) => [
        feature,
        {
          onStatuses: Array.from({ length: 6 }, () => ({ enabled: false })),
          onStates: [{ enabled: false }],
          ...(feature === 'fastForward' ? { rateByComprehension: { enabled: false } } : {}),
        },
      ])
    ),
  })),
};

export const annotationPlaybackRule = (statuses, rules = {}) => ({
  rules: { minWords: 0, maxWords: 0, minFrequency: 0, maxFrequency: 0, ...rules },
  onStatuses: Array.from({ length: 6 }, (_, status) => ({ enabled: statuses.includes(status) })),
  onStates: [{ enabled: false }],
});

export const annotationPlaybackSelection = (statuses) => ({
  onStatuses: Array.from({ length: 6 }, (_, status) => ({ enabled: statuses.includes(status) })),
  onStates: [{ enabled: false }],
});

export const annotationPlaybackSettings = (playbackConfig) => ({
  seekableTracks: 1,
  dictionaryTracks: nonAnnotationPlaybackSettings.dictionaryTracks.map((track, index) => ({
    dictionaryPlaybackConfig: {
      ...Object.fromEntries(
        Object.entries(track.dictionaryPlaybackConfig).map(([feature, config]) => [
          feature,
          { ...config, ...(index === 0 ? playbackConfig[feature] : {}) },
        ])
      ),
      ...(index === 0 && playbackConfig.selectOnPause !== undefined
        ? { selectOnPause: playbackConfig.selectOnPause }
        : {}),
    },
  })),
});

export const unfamiliarWordPlaybackConfig = {
  autoPause: annotationPlaybackRule([0, 1]),
  repeat: annotationPlaybackRule([0, 1]),
};

export const unfamiliarWordRepeatSettings = {
  autoPausePreference: 2,
  autoPauseResumeMode: 'fixed',
  autoPauseFixedDurationMs: 1000,
  autoPauseResumeDelayMs: 0,
  repeatCountPreference: 1,
  repeatsBeforeShowingSubtitles: 0,
  subtitleVisibility: 'whenDue',
  subtitleTriggerStartOffset: 0,
  subtitleTriggerEndOffset: 0,
};

# 方案

方案會組合播放模式與播放設定，讓你能在各種學習活動之間切換。可以在**設定 > 播放**、播放器控制項的播放模式旁，或行動版懸浮介面中選擇方案。選擇**已停用**可回到你的基礎設定。方案啟用期間，你儲存的播放設定、記住的播放速度與記住的模式都會保留。

## 建立與編輯方案

在播放分頁中選擇**編輯方案**。如果已選取方案，你會從該方案開始；否則會從目前的播放設定開始。選擇播放模式並變更你想包含的設定。這些變更會留在草稿中，儲存後才會影響播放。

選擇**儲存方案**以檢視設定並輸入最多 100 個字元的名稱。你可以在預覽中移除個別設定；略過的設定會使用你的基礎設定。播放模式一律以完整組合指定。

編輯現有方案時，不變更名稱即會更新該方案。在名稱欄位中輸入內容會建立新方案，即使之後改回原名稱也一樣。選擇**取消**可捨棄草稿。

## 匯入與分享

選擇**匯入方案**，貼上方案的 JSON，檢視其設定並確認。你可以在匯入前變更名稱與移除設定。匯入的方案會附加至你的清單並被選取。未知的設定與無效的設定值會被忽略。名稱與播放模式必須有效。

你也可以開啟匯入連結。它會開啟網頁應用程式，並準備好播放分頁與匯入預覽；確認匯入後方案才會生效。

開啟下拉選單中方案的預覽圖示，即可複製其 JSON 或分享匯入 URL。同一個預覽也可以經確認後刪除方案。使用上／下按鈕或在下拉選單中拖曳即可移動方案。方案移動後選取狀態會跟著移動；刪除選取的方案會停用方案功能。

## 鍵盤快捷鍵

在**鍵盤快捷鍵 > 播放**中設定**切換到下一個方案**、**切換到上一個方案**，以及**切換方案 #1** 至 **#10**。切換目前啟用的方案會停用方案功能。循環會依清單順序並包含**已停用**。方案啟用期間，播放設定與模式快捷鍵會顯示通知；若要變更那些設定，請編輯或停用方案。

## 常用方案

以下是一些適用於常見學習活動的實用預設方案。如果你有想分享的方案，或需要某項缺少的功能來建立理想方案，可以在 <a href={project.urls.discord}>Discord</a> 或 <a href={`${project.urls.repo}/issues/new/choose`}>GitHub</a> 上提出。

### 正常模式

使用你平常的播放設定，不啟用自動學習模式。建議盡可能簡化方案以外的設定，讓 `Disabled` 對應到正常播放行為。

### 對話聚焦

結合精簡播放與快轉模式來專注於對話。以 5 秒的最短略過間隔跳過空白，並以 3× 速度快轉其餘符合條件的空白，最短間隔為 1 秒。在每段空白前後各保留 150 毫秒的上下文，對話則以你的基礎播放速度播放。

<RecipePreset
  recipe={{
    ...dialogueFocusRecipe,
    settings: {
      ...nonAnnotationPlaybackSettings,
      ...dialogueFocusRecipe.settings,
    },
  }}
/>

### 空白快轉

觀看整部影片，同時以 3× 速度快轉符合條件的空白，最短間隔為 1 秒。在每段空白前後各保留 150 毫秒的上下文，對話則以你的基礎播放速度播放。

<RecipePreset
  recipe={{
    ...gapFastForwardRecipe,
    settings: {
      ...nonAnnotationPlaybackSettings,
      ...gapFastForwardRecipe.settings,
    },
  }}
/>

### 閱讀模式

在每句字幕開頭暫停以閱讀與查詞，然後手動繼續播放，在字幕可見時聽音訊。播放期間將滑鼠懸停在字幕上也會暫停影片；移開後則會繼續播放。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Reading mode',
    playbackModes: [3],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 1,
      autoPauseResumeMode: 'manual',
      pauseOnHoverMode: 1,
      subtitleVisibility: 'whenDue',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

### 聆聽模式

不看字幕聆聽，然後在每句字幕結尾自動暫停以顯示文字並確認理解。準備好後手動繼續播放。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Listening mode',
    playbackModes: [3],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 2,
      autoPauseResumeMode: 'manual',
      subtitleVisibility: 'whilePaused',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

### 僅音訊

播放時隱藏字幕並持續聆聽。需要協助時手動暫停以顯示目前字幕。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Audio only',
    playbackModes: [1],
    settings: {
      ...nonAnnotationPlaybackSettings,
      subtitleVisibility: 'whileManuallyPaused',
    },
  }}
/>

### 密集聆聽

每句字幕聆聽三次，每次播放後暫停 1 秒。前兩次播放時字幕保持隱藏，最後一次重播時才顯示字幕以確認理解。每次暫停後會自動繼續播放；可依需要自訂 1 秒的暫停時間。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Intensive listening',
    playbackModes: [3, 5],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 2,
      autoPauseResumeMode: 'fixed',
      autoPauseFixedDurationMs: 1000,
      autoPauseResumeDelayMs: 0,
      repeatCountPreference: 2,
      repeatsBeforeShowingSubtitles: 2,
      subtitleVisibility: 'whenDue',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

### 預讀聆聽

在每句字幕開頭暫停，用母語閱讀字幕，等字幕消失後，再不靠字幕聆聽音訊。閱讀時間為每字元 80 毫秒，最短 1 秒、最長 6 秒。文字消失後會再保持暫停 500 毫秒，然後自動繼續播放。編輯方案時可以調整這些時間。

在**受播放模式和鍵盤快捷鍵影響的字幕軌道**中選擇用於計算閱讀時間的軌道。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Primed listening',
    playbackModes: [3],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 1,
      autoPauseResumeMode: 'subtitleLength',
      autoPauseMinimumDurationMs: 1000,
      autoPauseMaximumDurationMs: 6000,
      autoPauseTimePerCharacterMs: 80,
      autoPauseResumeDelayMs: 500,
      subtitleVisibility: 'whilePaused',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

### 朗讀

先大聲朗讀每句字幕，再聆聽原始音訊，比較你的發音與節奏。播放會在開頭暫停並顯示字幕，然後依每字元 80 毫秒自動繼續播放，時間限制在 1–6 秒。每句字幕重複一次。請調整暫停時間，給自己足夠的朗讀時間。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Read aloud',
    playbackModes: [3, 5],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 1,
      autoPauseResumeMode: 'subtitleLength',
      autoPauseMinimumDurationMs: 1000,
      autoPauseMaximumDurationMs: 6000,
      autoPauseTimePerCharacterMs: 80,
      autoPauseResumeDelayMs: 0,
      repeatCountPreference: 1,
      repeatsBeforeShowingSubtitles: 0,
      subtitleVisibility: 'whenDue',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

### 跟讀

在字幕可見時，與原始音訊同時或稍微落後地說話，配合其節奏與發音。每句字幕重複一次，每次播放結尾暫停 1 秒後自動繼續播放。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Shadowing',
    playbackModes: [3, 5],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 2,
      autoPauseResumeMode: 'fixed',
      autoPauseFixedDurationMs: 1000,
      autoPauseResumeDelayMs: 0,
      repeatCountPreference: 1,
      repeatsBeforeShowingSubtitles: 0,
      subtitleVisibility: 'whenDue',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

### 回想

聆聽音訊，然後在句尾的自動暫停期間憑記憶大聲重述句子。播放與自動暫停期間字幕保持隱藏。說話時間為每字元 80 毫秒，限制在 1–6 秒，且每句字幕重複一次。依需要調整暫停時間；需要協助時，可在重播期間手動暫停以顯示文字。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Recall',
    playbackModes: [3, 5],
    settings: {
      ...nonAnnotationPlaybackSettings,
      autoPausePreference: 2,
      autoPauseResumeMode: 'subtitleLength',
      autoPauseMinimumDurationMs: 1000,
      autoPauseMaximumDurationMs: 6000,
      autoPauseTimePerCharacterMs: 80,
      autoPauseResumeDelayMs: 0,
      repeatCountPreference: 1,
      subtitleVisibility: 'whileManuallyPaused',
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
    },
  }}
/>

## 標註方案

這些預設需要啟用[標註](./annotation.md)，因為它們會使用標註資料。如果你有想分享的方案，或需要某項缺少的功能來建立理想方案，可以在 <a href={project.urls.discord}>Discord</a> 或 <a href={`${project.urls.repo}/issues/new/choose`}>GitHub</a> 上提出。

將你的目標語言字幕載入為**軌道 1**。這些預設會使用該軌道進行播放與詞彙選取。**不熟悉**是指**未收集**或**未知**。其他標註顯示偏好（例如讀音與顏色）則使用你的基礎設定。

### 不熟悉詞彙救援

字幕可見地觀看。當一行包含不熟悉的詞彙時，在該句結尾暫停 1 秒，然後重播一次。其他行則不中斷地繼續播放。暫停期間會選取第一個不熟悉的詞彙以供查詞。如果需要更多時間，請調整暫停時長。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Unfamiliar-word rescue',
    playbackModes: [3, 5],
    settings: {
      ...unfamiliarWordRepeatSettings,
      ...annotationPlaybackSettings({
        ...unfamiliarWordPlaybackConfig,
        selectOnPause: annotationPlaybackSelection([0, 1]),
      }),
    },
  }}
/>

### i+1 挖掘

專注於恰好包含一個未收集詞元的字幕。精簡播放會在符合條件的行之間跳過，播放會在每行結尾暫停直到你手動繼續，並選取未收集的詞元以供檢視或挖掘。

這會找出 i+1 候選，而非保證其他每個詞彙都是已知：一行也可能包含未知詞彙，而且同一個未收集詞彙重複出現也會分開計算。挖掘仍然是手動動作。

<RecipePreset
  recipe={{
    name: 'i+1 mining',
    playbackModes: [2, 3],
    settings: {
      ...annotationPlaybackSettings({
        autoPause: annotationPlaybackRule([0], { minWords: 1, maxWords: 1 }),
        condensed: annotationPlaybackRule([0], { minWords: 1, maxWords: 1 }),
        selectOnPause: annotationPlaybackSelection([0]),
      }),
      autoPausePreference: 2,
      autoPauseResumeMode: 'manual',
      subtitleVisibility: 'whenDue',
      streamingCondensedPlaybackMinimumSkipIntervalMs: 0,
      subtitleTriggerStartOffset: 0,
      subtitleTriggerEndOffset: 0,
      subtitleTriggerGapStartOffset: 0,
      subtitleTriggerGapEndOffset: 0,
    },
  }}
/>

### 不熟悉詞彙提示

在不熟悉詞彙可見、熟悉詞彙隱藏的情況下聆聽。包含不熟悉詞彙的行會在結尾暫停 1 秒，顯示完整文字，然後在提示還原後重播一次。暫停期間會選取第一個不熟悉的詞彙以供查詞。完全分詞後沒有不熟悉詞彙的行不會顯示字幕。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Unfamiliar-word hints',
    playbackModes: [3, 5],
    settings: {
      ...unfamiliarWordRepeatSettings,
      ...annotationPlaybackSettings({
        ...unfamiliarWordPlaybackConfig,
        selectOnPause: annotationPlaybackSelection([0, 1]),
        wordVisibility: {
          ...annotationPlaybackRule([0, 1]),
          hideWordsIndividuallyUntilThreshold: true,
          wholeSubtitleMatchThreshold: 1,
        },
      }),
    },
  }}
/>

### 不熟悉詞彙填空

閱讀每句字幕中熟悉的部分，同時不熟悉的詞彙保持隱藏，並嘗試從音訊與上下文補上缺少的詞彙。包含不熟悉詞彙的行會在結尾暫停 1 秒以顯示完整文字，然後在空缺還原後重播一次。已忽略的詞彙會保持可見。

<RecipePreset
  gapVariants
  recipe={{
    name: 'Unfamiliar-word cloze',
    playbackModes: [3, 5],
    settings: {
      ...unfamiliarWordRepeatSettings,
      ...annotationPlaybackSettings({
        ...unfamiliarWordPlaybackConfig,
        wordVisibility: {
          ...annotationPlaybackRule([2, 3, 4, 5]),
          onStates: [{ enabled: true }],
          hideWordsIndividuallyUntilThreshold: true,
          wholeSubtitleMatchThreshold: 1,
        },
      }),
    },
  }}
/>

### 自適應聆聽速度

當對話的估計理解度為 60% 或更低時以 1× 播放，並逐漸提升至理解度 100% 時的 1.8×。精簡播放會以 1 秒的最短間隔跳過空白，前後各保留 150 毫秒的上下文。其餘符合條件的空白會以 1.8× 播放。

編輯方案時可調整基礎速度與快轉速度，請讓快轉速度保持高於基礎速度。

<RecipePreset
  recipe={{
    name: 'Adaptive listening pace',
    playbackModes: [2, 4],
    settings: {
      ...annotationPlaybackSettings({ fastForward: { rateByComprehension: { enabled: true } } }),
      playbackRate: 1,
      fastForwardModePlaybackRate: 1.8,
      fastForwardPlaybackMinimumSkipIntervalMs: 1000,
      streamingCondensedPlaybackMinimumSkipIntervalMs: 1000,
      subtitleTriggerGapStartOffset: 150,
      subtitleTriggerGapEndOffset: -150,
    },
  }}
/>
