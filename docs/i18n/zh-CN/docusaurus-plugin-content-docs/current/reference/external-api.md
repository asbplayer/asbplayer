---
sidebar_position: 2
description: asbplayer 外部接口及其 WebSocket 服务器的技术参考。
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# 外部 API {#external-api}

本页是 asbplayer 外部接口的技术参考。可以通过以下方式调用该接口：

- <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>预打包的 WebSocket 服务器</a>。如何设置 WebSocket 服务器，请参阅[指南](../guides/web-socket-server.md)。
- （v1.23 及以上版本）使用通过 [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect) 建立的扩展间连接。如何从其他扩展连接到 asbplayer，请参阅[指南](../guides/external-extensions.md)。

## 命令 {#commands}

asbplayer 会响应以下以 JSON-RPC 消息表示的命令。OpenRPC 架构见[此处](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json)。

:::info
asbplayer 扩展 v1.22 及以下版本使用 `{ command, messageId, body }` 架构，而不是 `{ method, id, params }`。
:::

## `mine-subtitle` {#mine-subtitle}

默认从活动标签页挖掘。将 `mediaId` 设为 [`get-bound-media`](#get-bound-media) 返回的 ID，即可指定媒体。如果找不到媒体或媒体没有字幕，`published` 会是 `false`。

当 `postMineAction` 为 `2` 时，`noteId` 用于选择要更新的 Anki 笔记。省略该参数时，会更新最近添加的笔记。`noteId` 仅适用于流媒体；对于本地媒体会被忽略。

如果 `forceCapture` 列出 `audio` 或 `image`，即使录制设置已关闭，也会将对应媒体捕获到已保存的卡片中。即使捕获失败，卡片仍会保存，错误代码会记录在 `audio.error` 或 `image.error` 中（参见 [`get-mining-history`](#get-mining-history)）。

> `mediaId` 和 `noteId` 需要扩展 v1.20.0 或更高版本。

> `asbplayerCardId` 和 `forceCapture` 需要扩展程序 v1.24.0 或更高版本。

### 请求 {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "无", 1 = "显示 Anki 对话框", 2 = "更新上一张卡片", 3 = "导出卡片", 4 = "选择要更新的卡片"
            "postMineAction": 1,
            // 与 Anki 笔记类型对应的键值对
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // 来自 `get-bound-media` 的可选媒体 ID
            "mediaId": "a1b2c3d4e5f6",
            // postMineAction 为 2 时要更新的可选 Anki 笔记 ID（仅限流媒体）
            "noteId": 1752856898044,
            // 保存到 asbplayer 挖掘历史记录中的卡片可选 UUID。
            // 如果指定的卡片 ID 已存在于挖掘历史记录中，则替换已保存的卡片。
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // 即使录制设置已关闭也要捕获到已保存卡片中的媒体。
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### 响应 {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // 与请求中收到的 id 相同
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // 命令是否已成功发布到 asbplayer 客户端
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

默认将文件加载到活动标签页的媒体中；如果标签页中有多个视频，则会显示视频选择器。将 `mediaId` 设为 [`get-bound-media`](#get-bound-media) 返回的 ID，可将文件直接加载到指定媒体。

> `mediaId` 需要扩展 v1.23.0 或更高版本。更早版本会将文件加载到所有已绑定视频的标签页中。

### 请求 {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // 文件名，包含扩展名
            "name": "some-file.srt",
            // Base64 编码的文件内容
            "base64": "Zm9vYmFyY..."
        }],
        // 来自 `get-bound-media` 的可选媒体 ID
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### 响应 {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

默认在活动标签页的媒体中定位。将 `mediaId` 设为 [`get-bound-media`](#get-bound-media) 返回的 ID，即可指定媒体。

> `mediaId` 需要扩展 v1.20.0 或更高版本。定位本地媒体需要扩展 v1.23.0 或更高版本。

### 请求 {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //要定位的时间戳（秒）
        "timestamp": 30.5,
        // 来自 `get-bound-media` 的可选媒体 ID
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### 响应 {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> 需要扩展 v1.20.0 或更高版本。

返回 asbplayer 当前正在追踪的媒体，包括 `streaming` 和 `local` 媒体。

### 请求 {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### 响应 {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // 媒体的标识符
            "id": "a1b2c3d4e5f6",
            // 媒体类型："streaming" 或 "local"
            "type": "streaming",
            // 媒体的显示标题（如果有）
            "title": "Title of the Video",
            // 包含该媒体的标签页的网站图标（如果有）
            "faviconUrl": "https://example.com/favicon.ico",
            // 当前为此媒体加载的字幕轨道。未加载任何轨道时为空。
            "loadedSubtitles": [{
                // 轨道编号
                "trackNumber": 0,
                // 字幕轨道的文件名
                "fileName": "subtitles.srt"
            }],
            // 媒体的标签页是否为其窗口的活动标签页
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> 需要扩展程序 v1.24.0 或更高版本。

查询 asbplayer 的挖掘历史记录。

### 请求 {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // 应用于挖掘历史记录查询的可选筛选条件。
        "filter": {
            // 用于筛选的可选卡片 ID。未指定时（没有 cardIds 键）表示“任意卡片 ID”。
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // 必需的条数上限
        "limit": 10
    }
}
```

### 响应 {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // 获取的卡片
        "cards": [
            {
                // asbplayer 挖掘历史记录中的卡片 ID
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // 字幕模型
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // URL 字段（如果有）
                "url": "https://www.youtube.com/...",
                // 图像（如果有）
                "image": {
                    // Base64 编码的图像
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // 图像扩展名
                    "extension": "webp",
                    // 表示图像是否为动画的可选标志
                    "animated": true
                },
                // 音频（如果有）
                "audio": {
                    // Base64 编码的音频
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // 音频扩展名
                    "extension": "mp3",
                    // 音频填充起点
                    "paddingStart": 0,
                    // 音频填充终点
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

> 需要扩展 v1.20.0 或更高版本。

返回当前为某个媒体加载的字幕。默认使用活动标签页的媒体；传入 [`get-bound-media`](#get-bound-media) 返回的 `mediaId` 可指定媒体。
找不到匹配的媒体或没有加载字幕时，会返回空列表。

### 请求 {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // 来自 `get-bound-media` 的可选媒体 ID。省略时默认为活动标签页。
        "mediaId": "a1b2c3d4e5f6",
        // 来自 `get-bound-media` 的可选轨道编号。省略时返回所有已加载的轨道。
        "trackNumbers": [0]
    }
}
```

### 响应 {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // 已加载的字幕。`start`/`end` 以毫秒为单位；`track` 为已加载的轨道编号。
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> 需要扩展程序 v1.25.0 或更高版本。

返回单个视频的当前播放状态。默认针对活动标签页中的媒体；传入从 [`get-bound-media`](#get-bound-media) 返回的 `mediaId` 可指定媒体。
与 `get-bound-media` 不同，此状态会在收到请求时从视频中读取，因此可以轮询。
找不到匹配的媒体时，不会包含 `playbackState`。仅适用于流媒体。

### 请求 {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // 来自 `get-bound-media` 的可选媒体 ID。省略时默认使用活动标签页。
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### 响应 {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // 找不到匹配的媒体时不包含此字段
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // 字幕加载、替换或清除，或其时间发生变化时会改变。
            // 仅比较是否相等。
            "subtitlesRevision": 1795878000000,
            // 读取 `currentTimeMs` 时的墙上时钟时间（自 Unix 纪元以来的毫秒数）
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

返回 asbplayer 客户端信息，例如支持的协议。最新版 asbplayer 支持 JSON-RPC。

### 请求 {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // 用于关联探测响应的请求 id
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### 响应 {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

返回当前运行版本的 OpenRPC 文档。可以使用它获取当前的方法名称、参数、结果和传输标签，而不必将这些内容硬编码。

### 请求 {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### 响应 {#rpc-discover-response}

返回介绍受支持 JSON-RPC 方法的 OpenRPC 文档。完整文档见 [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json)。

## Error codes {#error-codes}

错误使用标准的 JSON-RPC 错误对象：

```javascript
{
    "jsonrpc": "2.0",
    // 与请求中收到的 id 相同；请求 id 不可用时为 null
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // 可选的附加详情
        "data": []
    }
}
```

| 代码     | 含义       | 说明                                                           |
| -------- | ---------- | -------------------------------------------------------------- |
| `-32700` | 解析错误   | 消息帧不是有效的 JSON。                                         |
| `-32600` | 请求无效   | 消息帧不是有效的 JSON-RPC 请求。                                |
| `-32601` | 找不到方法 | 未知方法，或该传输方式不支持此方法。                             |
| `-32602` | 参数无效   | 方法的参数未通过架构验证。                                      |
| `-32603` | 内部错误   | 处理程序执行失败，或返回的结果未通过验证。                      |
| `-32000` | 请求超时   | 服务器未能及时收到 asbplayer 的响应。                           |
| `-32001` | 没有客户端 | 没有已连接的 asbplayer 可供服务器转发请求。                     |
| `-32002` | 未获批准   | 外部扩展在获得批准前发送了命令。                                |

通知不会收到响应，即使处理失败也是如此。对于 `id` 不可用的请求，错误响应中的 `id` 为 `null`。

Go 服务器的 HTTP 桥接会将这些错误映射为 HTTP 状态码；请参阅 [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes)。
