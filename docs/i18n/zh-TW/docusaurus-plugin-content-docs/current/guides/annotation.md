---
sidebar_position: 1
---

import project from '@site/src/project';

# 標註 {#annotation}

asbplayer 可以標註字幕，以更好地協助語言學習。標註功能包括：

- **詞彙樣式**：依詞彙狀態設定顏色／底線／外框等
    - 已知狀態可以從 Anki、WaniKani 取得並同步，和／或在 asbplayer 本機追蹤（包含匯入／匯出功能，協助你建立初始的已知詞彙）
- **詞彙收集**：直接在字幕中標記並追蹤詞彙
- **讀音標註**：在每個詞彙上方顯示讀音，或依狀態顯示
- **詞頻標註**：在每個詞彙下方顯示依排名的詞頻，或依狀態顯示（需要至少一本依排名的詞頻字典）
- **高低音調標註**：在假名注音或假名詞彙上顯示音調型態（需要至少一本高低音調字典）
- **詞彙釋義標註**：為每個詞彙顯示簡短定義或說明
- **統計與理解度**：提供目前媒體已知詞彙的洞察資訊。
- **自適應播放**：使用播放模式與標註資料最佳化你的學習體驗。
- **詞彙瀏覽器**：管理本機詞彙並檢視從外部來源同步的詞彙。
- **未來版本還有更多功能！**

:::info
標註功能需要已設定的 [Yomitan](https://yomitan.wiki/) 執行個體與 [yomitan-api](https://github.com/yomidevs/yomitan-api)。

如果你依賴**本機詞庫**，建議安裝 asbplayer 瀏覽器擴充功能，以降低瀏覽器刪除已儲存詞彙的機率。如果無法安裝擴充功能，建議定期將設定和／或本機詞彙匯出備份。
:::

## 設定 {#setup}

1. 開啟 asbplayer **設定**。
2. 前往**標註**區段。
3. 選取你想要設定的軌道。
4. 為該軌道設定 **Yomitan URL**。
    - 你需要已設定的 [Yomitan](https://yomitan.wiki/) 執行個體與 [yomitan-api](https://github.com/yomidevs/yomitan-api)。
    - 如果 URL 無效或無法連線，asbplayer 會在設定旁顯示錯誤。
    - 詞頻資訊需要你的 Yomitan 執行個體至少有一本依排名的詞頻字典。
5. （Anki 使用者）設定要從哪些卡片取得已知狀態資訊
    - [`Anki 牌組`](../reference/settings.md#anki-decks)通常應留空，以從所有牌組取得資訊；依欄位篩選通常就已足夠。
    - [`Anki 單字欄位`](../reference/settings.md#anki-word-fields)對應 Anki 筆記中只包含目標詞彙的欄位。
    - [`Anki 例句欄位`](../reference/settings.md#anki-sentence-fields)只應用於沒有專用單字欄位的 Anki 筆記（例如句子牌組）。當詞彙不在 Anki 單字欄位中時，這些欄位會作為備援。
    - 若要填入詞庫，請在設定這些欄位後使用[`重建 Anki 詞庫`](../reference/settings.md#re-build-anki-word-database)。
6. （WaniKani 使用者）前往 [WaniKani > 設定 > API 權杖](https://www.wanikani.com/settings/personal_access_tokens)建立 asbplayer 用的權杖。
    - 在 `Token Description` 欄位輸入 `asbplayer`，所有 `Permissions` 都保持不勾選，因為 asbplayer 只需要 WaniKani 帳號的讀取權限。
    - 點擊 `Generate token`，將產生的權杖複製到 [`WaniKani API 權杖`](../reference/settings.md#wanikani-api-token)。
    - 若要填入詞庫，請在設定 API 權杖後使用[`重建 WaniKani 詞庫`](../reference/settings.md#re-build-wanikani-word-database)。
7. 為該軌道啟用你想要的標註功能（樣式、讀音、詞頻、高低音調等）。依需要自訂其他設定。
8. 各選項的詳細說明請參閱設定參考中的[標註](../reference/settings.md#annotation)章節。鍵盤操作列於[標註鍵盤快捷鍵](../reference/settings.md#annotation-keyboard-shortcuts)群組。

## 疑難排解 {#troubleshooting}

標註問題的疑難排解請參閱文件中的[常見問題](../common-issues.md#annotation)章節。如果在那裡找不到解決方法，請在 <a href={project.urls.discord}>Discord</a> 與我們聯繫，或提交一份<a href={`${project.urls.repo}/issues`}>錯誤回報</a>，詳細說明你的問題與重現步驟。
