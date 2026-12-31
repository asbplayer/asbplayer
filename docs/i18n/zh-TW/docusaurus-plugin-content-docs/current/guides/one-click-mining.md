---
sidebar_position: 8
---

import project, { ankiConnectUrl, webSocketUrl } from '@site/src/project';

# 一鍵挖掘 {#one-click-mining}

asbplayer 很擅長將字幕與影片內容連結至 AnkiConnect，但本身無法自動提供詞彙釋義。因此，大多數句子挖掘流程需要使用者進行兩到三次滑鼠或鍵盤操作。

如果將 asbplayer 與下列應用程式搭配使用，就能實現一鍵挖掘：

- 提供缺少的詞彙釋義資訊，且
- 已經與 AnkiConnect 整合。

[Yomitan](https://yomitan.wiki/) 就是這類應用程式的一個例子。

## 安裝並設定 Yomitan {#install-and-configure-yomitan}

依照 [Yomitan 網站](https://yomitan.wiki/)上的說明安裝 Yomitan，並為你的目標語言設定字典。如果你還沒安裝，也需要為 Anki 新增 [AnkiConnect](https://ankiweb.net/shared/info/2055492159)。

在 Yomitan 的 Anki 設定中：

- AnkiConnect 伺服器位址應使用預設值（<code>{ankiConnectUrl}</code>）。
- Yomitan 應使用與 asbplayer 相同的**筆記類型**。

## 安裝 asbplayer Anki 外掛 {#install-the-asbplayer-anki-add-on}

此擴充功能需要至少 Anki 25.02。它尚未在 AnkiWeb 上架，因此必須從檔案安裝：

1. 從<a href={`${project.urls.repo}/releases?q=${encodeURIComponent(project.releases.ankiAddon.releaseTitlePrefix)}`}>發行頁面</a>下載最新的 `.ankiaddon` 檔案。
2. 開啟檔案並在彈出視窗中按下**是**。
3. 重新啟動 Anki。

## 將 asbplayer 連線至外掛 {#connect-asbplayer-to-the-add-on}

在 asbplayer 擴充功能的<a href={new URL('?view=settings#misc-settings', project.urls.app).href}>雜項設定</a>（靠近底部）中啟用 WebSocket 用戶端。保留預設的 WebSocket 伺服器 URL（<code>{webSocketUrl}</code>），它與外掛的預設值相同。

## 照常使用 **Yomitan** 挖掘 {#mine-with-yomitan-as-usual}

使用 Yomitan 挖掘句子時，建立的卡片會已經包含詞彙釋義、圖片與音訊。

若要一律使用 asbplayer 的字幕文字作為句子欄位，請在**挖掘**設定中啟用[**一律將字幕文字填入句子欄位**](../reference/settings.md#always-use-subtitle-text-for-sentence-field)。這會以所有軌道中挖掘的字幕文字取代 Yomitan 提供的句子文字。

如果你從同一句字幕挖掘多個詞彙，**更新上一張卡片**也可以更新先前符合的卡片。啟用[**句子更新**](../reference/settings.md#update-sentence-for-cards-with-the-same-subtitle-text)可共用句子與任何已設定的字幕軌道，或啟用[**圖片／音訊更新**](../reference/settings.md#update-all-cards-with-the-same-subtitle-text)可共用截圖與音訊片段。

## 外掛設定

外掛的設定可以在 Anki 的**工具 > 外掛程式**中選取該外掛並按下**設定**來變更。`postMineAction` 是 Yomitan 新增卡片後 asbplayer 執行的動作（預設：<code>{project.services.webSocket.postMineAction}</code>）。將它設為 `2`（更新上一張卡片）即可實現一鍵挖掘流程。如果 `port` 有變更，asbplayer 的 WebSocket 伺服器 URL 也必須跟著變更。
