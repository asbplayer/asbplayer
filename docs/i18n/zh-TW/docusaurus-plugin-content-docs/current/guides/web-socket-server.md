---
sidebar_position: 9
---

import project, { webSocketHttpUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# WebSocket 伺服器 {#websocket-server}

asbplayer 利用 WebSocket 連線的雙向特性，提供可從瀏覽器外部存取的介面。

在此設計中，asbplayer 是**WebSocket 用戶端**，與在使用者電腦本機執行的 **WebSocket 伺服器**維持連線。伺服器接著提供 HTTP 介面，用來觸發傳送給用戶端 asbplayer 的指令。預先封裝伺服器的技術參考請見[此處](../reference/external-api.md)。

伺服器最初的設計目的是實現一鍵挖掘流程，使用 asbplayer 提供的媒體充實 AnkiConnect 的 `addNote` 請求，因此它的主要功能之一也是作為 **AnkiConnect 代理伺服器**。

:::note
一鍵挖掘的首選方式是使用 [asbplayer Anki 外掛](./one-click-mining.md#install-the-asbplayer-anki-add-on)。下方說明的 AnkiConnect 代理伺服器是另一種選擇。
:::

## 執行伺服器 {#run-the-server}

1. 複製 <a href={project.urls.repo}>asbplayer 儲存庫</a>。

    <CodeBlock language="bash">{`git clone ${project.urls.repo}.git asbplayer`}</CodeBlock>

2. 如果尚未安裝，請安裝 [Golang](https://go.dev/dl/)。
3. 執行伺服器：

    ```
    cd asbplayer/scripts/web-socket-server
    go run .
    ```

代理伺服器非常輕量，因此讓它在背景執行沒有問題。在 Windows 上，可以使用 [RBTray](https://github.com/benbuck/rbtray) 將其最小化至工作列。

## 將 asbplayer 連線至伺服器 {#connect-asbplayer-to-the-server}

從<a href={new URL('?view=settings#misc-settings', project.urls.app).href}>雜項設定</a>設定並啟用 asbplayer 的 WebSocket 用戶端。asbplayer 預設已經指向 WebSocket 伺服器的預設 IP 位址與連接埠，因此一般來說只需要啟用 WebSocket 用戶端即可。

## 透過 AnkiConnect 代理伺服器進行一鍵挖掘 {#one-click-mining-with-the-ankiconnect-proxy}

依照 [Yomitan 網站](https://yomitan.wiki/)上的說明安裝 Yomitan，並為你的目標語言設定字典。

然後設定 Yomitan：

- AnkiConnect URL 應指向 AnkiConnect 代理伺服器，而非 AnkiConnect。預設代理伺服器 URL 為 <code>{webSocketHttpUrl}</code>。
- Yomitan 應使用與 asbplayer 相同的**筆記類型**。

使用 Yomitan 挖掘句子時，建立的卡片會已經包含詞彙釋義、圖片與音訊。如果代理伺服器的 `POST_MINE_ACTION` 為 `2`（更新上一張卡片），就能實現真正的一鍵挖掘流程。詳情請參閱[伺服器設定](#server-configuration)。

若要一律使用 asbplayer 的字幕文字作為句子欄位，請在**挖掘**設定中啟用[**一律將字幕文字填入句子欄位**](../reference/settings.md#always-use-subtitle-text-for-sentence-field)。這會以所有軌道中挖掘的字幕文字取代 Yomitan 提供的句子文字。

## API 參考 {#api-reference}

針對可透過 WebSocket 連線傳送給 asbplayer 的支援指令說明，請參閱[技術參考](../reference/external-api.md#commands)。

## 以 HTTP 為基礎的 API {#http-based-api}

WebSocket 伺服器實作了以 HTTP 為基礎的 API，可觸發已記錄的[指令](../reference/external-api#external-api)。

- `POST asbplayer/load-subtitles`（請求主體可選用 `mediaId`）（<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/load-subtitles`}>指令碼</a>）
- `POST asbplayer/mine-subtitle`（引數以 JSON `{ fields, postMineAction, mediaId?, noteId?, asbplayerCardId? }` 指定）（<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/mine-subtitle`}>指令碼</a>）
- `POST asbplayer/seek`（請求主體可選用 `mediaId`）（<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/seek`}>指令碼</a>）
- `GET asbplayer/bound-media`（<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/bound-media`}>指令碼</a>）
- `GET asbplayer/subtitles`（可選用 `?mediaId=...&trackNumbers=0,1`）（<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/subtitles`}>指令碼</a>）
- `GET asbplayer/mining-history`（<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/mining-history`}>指令碼</a>）

## AnkiConnect 代理伺服器 {#ankiconnect-proxy}

WebSocket 伺服器也扮演 AnkiConnect 代理伺服器的角色，讓 `addNote` 請求可以使用 asbplayer 提供的內容（例如音訊與截圖）充實卡片。

除 `addNote` 外，代理伺服器會原樣傳遞所有 AnkiConnect 請求。在 `addNote` 的情況下，代理伺服器的具體行為取決於下方說明的設定中的 `POST_MINE_ACTION` 值。

## 伺服器設定 {#server-configuration}

伺服器透過放在同目錄、與它相鄰的 `.env` 檔案進行設定。以下是附有說明的範例檔案。

```
# 代理伺服器將監聽的連接埠
PORT=8766

# AnkiConnect URL
ANKI_CONNECT_URL=http://127.0.0.1:8765

# 代理伺服器收到 addNote 請求時 asbplayer 要執行的動作
# 0 = '無'
# 1 = '開啟 Anki 對話框'
# 2 = '更新上一張卡片'（在傳遞原始 addNote 請求後，使用 asbplayer 媒體更新上一張卡片）
# 3 = '匯出卡片'
POST_MINE_ACTION=2
```
