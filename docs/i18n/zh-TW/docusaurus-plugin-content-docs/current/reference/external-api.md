---
sidebar_position: 2
description: asbplayer 外部介面與實作它的 WebSocket 伺服器的技術參考。
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# 外部 API {#external-api}

本頁旨在作為 asbplayer 外部介面的技術參考。以下是可以呼叫該介面的方式：

- <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>預先封裝的 WebSocket 伺服器</a>。設定 WebSocket 伺服器的方式請參閱[指南](../guides/web-socket-server.md)。
- （v1.23 以上）使用透過 [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect) 取得的擴充功能對擴充功能連線。從其他擴充功能連線至 asbplayer 的方式請參閱[指南](../guides/external-extensions.md)。

## 指令 {#commands}

asbplayer 會回應以下指令，以 JSON-RPC 訊息表示。OpenRPC 結構描述可於[此處](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json)找到。

:::info
v1.22 及以下的 asbplayer 擴充功能支援結構描述 `{ command, messageId, body }`，而非 `{ method, id, params }`。
:::

## `mine-subtitle` {#mine-subtitle}

預設會從目前分頁挖掘。將 `mediaId` 設為 [`get-bound-media`](#get-bound-media) 回傳的 ID，即可指定特定媒體。如果找不到媒體或媒體沒有字幕，`published` 為 `false`。

當 `postMineAction` 為 `2` 時，`noteId` 會選取要更新的 Anki 筆記。如果省略，則更新最後新增的筆記。`noteId` 僅適用於串流媒體，對本機媒體會被忽略。

當 `forceCapture` 列出 `audio` 或 `image` 時，即使錄音設定已關閉，該媒體仍會擷取至儲存的卡片。擷取失敗仍會儲存卡片，錯誤代碼會放在 `audio.error` 或 `image.error`（參見 [`get-mining-history`](#get-mining-history)）。

> `mediaId` 與 `noteId` 需要擴充功能 v1.20.0 以上。

> `asbplayerCardId` 與 `forceCapture` 需要擴充功能 v1.24.0 以上。

### 請求 {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "無", 1 = "顯示 Anki 對話框", 2 = "更新上一張卡片", 3 = "匯出卡片", 4 = "選取要更新的卡片"
            "postMineAction": 1,
            // 對應 Anki 筆記類型的鍵值對
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // 選填的媒體 ID，來自 `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // 當 postMineAction 為 2 時要更新的選填 Anki 筆記 ID（僅限串流媒體）
            "noteId": 1752856898044,
            // 儲存至 asbplayer 挖掘紀錄之卡片的選填卡片 UUID。
            // 如果指定的卡片 ID 已存在於挖掘紀錄中，儲存的卡片會被取代。
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // 即使錄音設定關閉，也要擷取至儲存卡片的媒體。
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### 回應 {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // 與請求中收到相同的 id
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // 指令是否成功發布至 asbplayer 用戶端
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

預設會將檔案載入至目前分頁的媒體，當分頁有多部影片時會顯示影片選擇器。將 `mediaId` 設為 [`get-bound-media`](#get-bound-media) 回傳的 ID，即可將檔案直接載入至該媒體。

> `mediaId` 需要擴充功能 v1.23.0 以上。較早的版本會將檔案載入至每個有綁定影片的分頁。

### 請求 {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // 檔案名稱，包含副檔名
            "name": "some-file.srt",
            // Base64 編碼的檔案內容
            "base64": "Zm9vYmFyY..."
        }],
        // 選填的媒體 ID，來自 `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### 回應 {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

預設會跳轉目前分頁的媒體。將 `mediaId` 設為 [`get-bound-media`](#get-bound-media) 回傳的 ID，即可指定特定媒體。

> `mediaId` 需要擴充功能 v1.20.0 以上。跳轉本機媒體需要擴充功能 v1.23.0 以上。

### 請求 {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        // 要跳轉的時間戳記（秒）
        "timestamp": 30.5,
        // 選填的媒體 ID，來自 `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### 回應 {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> 需要擴充功能 v1.20.0 以上。

回傳 asbplayer 目前追蹤的媒體，包括 `streaming` 與 `local` 媒體。

### 請求 {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### 回應 {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // 媒體的識別碼
            "id": "a1b2c3d4e5f6",
            // 媒體類型："streaming" 或 "local"
            "type": "streaming",
            // 媒體的顯示標題（若有）
            "title": "Title of the Video",
            // 包含該媒體之分頁的 Favicon（若有）
            "faviconUrl": "https://example.com/favicon.ico",
            // 此媒體目前載入的字幕軌道。未載入任何軌道時為空。
            "loadedSubtitles": [{
                // 軌道編號
                "trackNumber": 0,
                // 字幕軌道的檔案名稱
                "fileName": "subtitles.srt"
            }],
            // 媒體所在分頁是否為其視窗的作用中分頁
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> 需要擴充功能 v1.24.0 以上。

查詢 asbplayer 的挖掘歷史。

### 請求 {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // 套用至挖掘紀錄查詢的選填篩選條件。
        "filter": {
            // 要篩選的選填卡片 ID。未指定時（沒有 cardIds 鍵）表示「任何卡片 ID」。
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // 必填的限制數量
        "limit": 10
    }
}
```

### 回應 {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // 取得的卡片
        "cards": [
            {
                // asbplayer 挖掘紀錄中的卡片 ID
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // 字幕模型
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // URL 欄位（若有）
                "url": "https://www.youtube.com/...",
                // 圖片（若有）
                "image": {
                    // Base64 編碼的圖片
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // 圖片副檔名
                    "extension": "webp",
                    // 表示圖片為動態圖片的選填旗標
                    "animated": true
                },
                // 音訊（若有）
                "audio": {
                    // Base64 編碼的音訊
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // 音訊副檔名
                    "extension": "mp3",
                    // 音訊開頭留白
                    "paddingStart": 0,
                    // 音訊結尾留白
                    "paddingEnd": 500,
                    // 播放速度
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> 需要擴充功能 v1.20.0 以上。

回傳某個媒體目前載入的字幕。預設會針對目前分頁的媒體；傳入來自 [`get-bound-media`](#get-bound-media) 的 `mediaId` 即可指定特定媒體。
找不到符合的媒體或未載入字幕時，會回傳空清單。

### 請求 {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // 選填的媒體 ID，來自 `get-bound-media`。省略時預設為目前分頁。
        "mediaId": "a1b2c3d4e5f6",
        // 選填的軌道編號，來自 `get-bound-media`。省略時回傳所有已載入的軌道。
        "trackNumbers": [0]
    }
}
```

### 回應 {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // 已載入的字幕。`start`/`end` 以毫秒為單位；`track` 為已載入的軌道編號。
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> 需要擴充功能 v1.25.0 以上。

回傳單一影片目前的播放狀態。預設會針對目前分頁的媒體；傳入來自 [`get-bound-media`](#get-bound-media) 的 `mediaId` 即可指定特定媒體。
與 `get-bound-media` 不同，狀態會在提出請求時從影片讀取，因此可以輪詢。
找不到符合的媒體時不會有 `playbackState`。僅限串流媒體。

### 請求 {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // 選填的媒體 ID，來自 `get-bound-media`。省略時預設為目前分頁。
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### 回應 {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // 找不到符合的媒體時不存在
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // 字幕載入、取代、清除或時間變更時會改變。
            // 僅用於相等比較。
            "subtitlesRevision": 1795878000000,
            // 讀取 `currentTimeMs` 時的實際時間（自紀元起的毫秒數）
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

回傳 asbplayer 用戶端資訊，例如支援的通訊協定。最新版本的 asbplayer 支援 JSON-RPC。

### 請求 {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // 用於對應探測回應的請求 ID
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### 回應 {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

回傳目前建置版本的 OpenRPC 文件。用它來探索目前的方法名稱、參數、結果與傳輸標籤，而不必硬編碼。

### 請求 {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### 回應 {#rpc-discover-response}

回傳描述所支援 JSON-RPC 方法的 OpenRPC 文件。完整文件請參閱 [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json)。

## 錯誤代碼 {#error-codes}

錯誤使用標準 JSON-RPC 錯誤物件：

```javascript
{
    "jsonrpc": "2.0",
    // 與請求中收到相同的 id，或當請求 id 無法使用時為 null
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // 選填的額外詳細資訊
        "data": []
    }
}
```

| 代碼     | 意義          | 備註                                                           |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | 解析錯誤      | 框架不是有效的 JSON。                                    |
| `-32600` | 無效請求  | 框架不是有效的 JSON-RPC 請求。                      |
| `-32601` | 找不到方法 | 未知的方法，或該傳輸方式不支援的方法。      |
| `-32602` | 無效參數   | 方法的參數未通過結構描述驗證。                   |
| `-32603` | 內部錯誤   | 處理常式失敗，或回傳的結果未通過驗證。 |
| `-32000` | 請求逾時  | 伺服器未在時間內收到 asbplayer 的回應。     |
| `-32001` | 沒有用戶端       | 伺服器沒有已連線的 asbplayer 可轉送請求。  |
| `-32002` | 未獲核准     | 外部擴充功能在獲得核准前傳送了指令。     |

通知永遠不會收到回應，包括處理失敗時。`id` 無法使用的請求會收到 `id: null` 的錯誤回應。

Go 伺服器的 HTTP 橋接器會將這些錯誤對應至 HTTP 狀態碼；參見 [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes)。
