---
sidebar_position: 9.5
---

import project from '@site/src/project';

# 外部擴充功能 {#external-extensions}

自 v1.23 起，asbplayer 提供了讓其他瀏覽器擴充功能與它通訊的方式。任何透過 [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect) 連線至 asbplayer 並取得使用者同意的擴充功能，都可以透過該連線發出[指令](../reference/external-api.md)。

以這種方式與 asbplayer 整合的擴充功能範本實作位於<a href={`${project.urls.externalExtensionTemplateRepo}`}>此處</a>。

與 asbplayer 整合的外部擴充功能清單請見[此處](../compatibility.md#external-extensions)。

## 連線並取得使用者同意

任何想要與 asbplayer 通訊的擴充功能都必須先使用類似下方的程式碼連線。asbplayer 的擴充功能 ID 可以從瀏覽器的擴充功能管理員取得（Chrome 為 `chrome://extensions`，Firefox 為 `about:addons`）。

```typescript
const port = browser.runtime.connect(<asbplayer extension ID>, {
    name: 'asbplayer-external-v1', // 必須與此字串完全一致
});
```

使用 `initialize` 請求同意，它會立即以目前狀態回應。

```typescript
port.postMessage({
    jsonrpc: '2.0',
    id: crypto.randomUUID(),
    method: 'initialize',
    params: {
        name: 'external-extension-name', // 自行回報的名稱
        version: '1.2.3', // 自行回報的版本
    },
});
```

如果擴充功能尚未獲得同意，asbplayer 會將連線註冊為待處理、提示使用者，並回應：

```json
{
    "jsonrpc": "2.0",
    "id": "<the id from the initialize request>",
    "result": { "state": "pending" }
}
```

輪詢 `approval-state` 以查看使用者是否已同意連線請求。

```json
{
    "jsonrpc": "2.0",
    "id": "<request id>",
    "method": "approval-state",
    "params": {}
}
```

一旦獲得同意，`approval-state` 會回傳 `{ "state": "approved" }`，連線便可發出指令。如果遭到拒絕，`approval-state` 會回傳一次 `{ "state": "denied" }`，接著 asbplayer 會關閉連接埠。一旦遭到拒絕，請求的擴充功能在 24 小時內無法再次請求同意。

指令可以依照[文件所述](../reference/external-api.md)發出。例如：

```typescript
port.postMessage({
    jsonrpc: '2.0',
    id: crypto.randomUUID(),
    method: 'get-bound-media',
    params: {},
});
```

成功時 asbplayer 會回應 `{ jsonrpc, id, result }`，失敗時則回應 `{ jsonrpc, id, error }`。
