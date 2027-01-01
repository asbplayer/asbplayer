---
sidebar_position: 2
description: Technical reference for asbplayer’s external interface and the WebSocket server that implements it.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# External API {#external-api}

This page is intended to be an technical reference on asbplayer's external interface. Below are ways to call the interface:

- The <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>pre-packaged WebSocket server</a>. See the [guide](../guides/web-socket-server.md) for how to setup the WebSocket server.
- (v1.23 and above) Using an extension-to-extension connection obtained from [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). See the [guide](../guides/external-extensions.md) for how to connect to asbplayer from another extension.

## Commands {#commands}

asbplayer responds to the following commands, represented as JSON-RPC messages. The OpenRPC schema can be found [here](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
asbplayer extensions v1.22 and below support the schema `{ command, messageId, body }` instead of `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

Mines from the active tab by default. Set `mediaId` to an ID returned by [`get-bound-media`](#get-bound-media) to target specific media. If the media is not found or has no subtitles, `published` is `false`.

When `postMineAction` is `2`, `noteId` selects the Anki note to update. If omitted, the last-added note is updated. `noteId` applies to streaming media only and is ignored for local media.

When `forceCapture` lists `audio` or `image`, that media is captured onto the saved card even when the recording settings are off. Failed captures still save the card, with the error code in `audio.error` or `image.error` (see [`get-mining-history`](#get-mining-history)).

> `mediaId` and `noteId` require extension v1.20.0 or later.

> `asbplayerCardId` and `forceCapture` require extension v1.24.0 or later.

### Request {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "None", 1 = "Show Anki dialog", 2 = "Update last card", 3 = "Export card", 4 = "Select cards to update"
            "postMineAction": 1,
            // Key-value pairs corresponding to an Anki note type
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // Optional media id from `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // Optional Anki note id to update when postMineAction is 2 (streaming media only)
            "noteId": 1752856898044,
            // Optional card UUID for card that is saved into asbplayer's mining history.
            // If the specified card ID already exists in mining history, then the saved card is replaced.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Media to capture onto the saved card even when the recording settings are off.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Response {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Same id received in request
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Whether the command was successfully published to an asbplayer client
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Loads the files into the active tab's media by default, showing the video selector when the tab has more than one video. Set `mediaId` to an ID returned by [`get-bound-media`](#get-bound-media) to load the files directly into that media.

> `mediaId` requires extension v1.23.0 or later. Earlier versions load the files into every tab with a bound video

### Request {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Name of the file, including its extension
            "name": "some-file.srt",
            // Base64-encoded file contents
            "base64": "Zm9vYmFyY..."
        }],
        // Optional media id from `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Response {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Seeks the active tab's media by default. Set `mediaId` to an ID returned by [`get-bound-media`](#get-bound-media) to target specific media.

> `mediaId` requires extension v1.20.0+. Seeking local media requires extension v1.23.0+

### Request {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //The timestamp to seek in seconds
        "timestamp": 30.5,
        // Optional media id from `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Response {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Requires extension v1.20.0+

Returns the media asbplayer is currently tracking, including both `streaming` and `local` media.

### Request {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Response {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Identifier for the media
            "id": "a1b2c3d4e5f6",
            // Type of media: "streaming" or "local"
            "type": "streaming",
            // Display title for the media, if available
            "title": "Title of the Video",
            // Favicon of the tab containing the media, if available
            "faviconUrl": "https://example.com/favicon.ico",
            // Subtitle tracks currently loaded for this media. Empty if none are loaded.
            "loadedSubtitles": [{
                // Track number
                "trackNumber": 0,
                // File name of the subtitle track
                "fileName": "subtitles.srt"
            }],
            // Whether the media's tab is the active tab of its window
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Requires extension v1.24.0+

Queries asbplayer mining history.

### Request {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Optional filter to apply to mining history query.
        "filter": {
            // Optional card IDs to filter on. If not specified (no cardIds key), means "any card ID."
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Required limit
        "limit": 10
    }
}
```

### Response {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Fetched cards
        "cards": [
            {
                // Card ID in asbplayer's mining history
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Subtitle model
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // URL field if present
                "url": "https://www.youtube.com/...",
                // Image if present
                "image": {
                    // Base64-encoded image
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Image extension
                    "extension": "webp",
                    // Optional flag indicating the image is animated
                    "animated": true
                },
                // Audio if present
                "audio": {
                    // Base64-encoded audio
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Audio extension
                    "extension": "mp3",
                    // Audio padding start
                    "paddingStart": 0,
                    // Audio padding end
                    "paddingEnd": 500,
                    // Playback rate
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Requires extension v1.20.0+

Returns the subtitles currently loaded for a piece of media. By default it targets the active tab's media; pass a `mediaId` from [`get-bound-media`](#get-bound-media) to target specific media.
Returns an empty list when no matching media is found or no subtitles are loaded.

### Request {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // Optional media id from `get-bound-media`. Defaults to the active tab when omitted.
        "mediaId": "a1b2c3d4e5f6",
        // Optional track numbers from `get-bound-media`. Returns all loaded tracks when omitted.
        "trackNumbers": [0]
    }
}
```

### Response {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Loaded subtitles. `start`/`end` are in milliseconds; `track` is the loaded track number.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Requires extension v1.25.0+

Returns the current playback state of a single video. By default it targets the active tab's media; pass a `mediaId` from [`get-bound-media`](#get-bound-media) to target specific media.
Unlike `get-bound-media`, the state is read from the video when the request is made, so it can be polled.
`playbackState` is absent when no matching media is found. Streaming media only.

### Request {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // Optional media id from `get-bound-media`. Defaults to the active tab when omitted.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Response {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Absent when no matching media is found
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Changes when subtitles are loaded, replaced or cleared, or their timing changes.
            // Compare for equality only.
            "subtitlesRevision": 1795878000000,
            // Wall-clock time (milliseconds since the epoch) at which `currentTimeMs` was read
            "sampledAt": 1795878123456
        }
    }
}
```

## `shortcut` {#shortcut}

> Requires extension v1.26.0+

Runs an asbplayer [keyboard shortcut](./settings.md#keyboard-shortcuts) by name, whether or not it has a key assigned. By default it runs on the active tab's media; pass a `mediaId` from [`get-bound-media`](#get-bound-media) to target specific media. Streaming media only.

### Request {#shortcut-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "0c7a4d1e-52b8-4f6a-8d3e-91b5c2f7a604",
    "method": "shortcut",
    "params": {
        // Name of the shortcut, e.g. `togglePlay`, `toggleSubtitles` or `seekToNextSubtitle`.
        // The OpenRPC schema lists all of them.
        "name": "togglePlay",
        // Optional media id from `get-bound-media`. Defaults to the active tab when omitted.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

Shortcuts that need a real key press or a hovered word are not available: `toggleSidePanel`, `openStatistics`, `copyCurrentSubtitle`, `toggleHoveredTokenIgnored` and `markHoveredToken0` to `markHoveredToken5`.

### Response {#shortcut-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "0c7a4d1e-52b8-4f6a-8d3e-91b5c2f7a604",
    "result": {
        // `false` when no matching media is found, or when the shortcut has nothing to act on
        // (e.g. no subtitles are loaded)
        "executed": true
    }
}
```

## `client-info` {#client-info}

Returns asbplayer client info, such as supported protocols. The latest versions of asbplayer support JSON-RPC.

### Request {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // Request id used to correlate the probe response
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Response {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Returns the OpenRPC document for the running build. Use it to discover the current method names, params, results, and transport tags instead of hard-coding them.

### Request {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Response {#rpc-discover-response}

Returns the OpenRPC document describing the supported JSON-RPC methods. See [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json) for the full document.

## Error codes {#error-codes}

Errors use the standard JSON-RPC error object:

```javascript
{
    "jsonrpc": "2.0",
    // Same id received in request, or null when the request id is unusable
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Optional additional details
        "data": []
    }
}
```

| Code     | Meaning          | Notes                                                           |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Parse error      | The frame is not valid JSON.                                    |
| `-32600` | Invalid request  | The frame is not a valid JSON-RPC request.                      |
| `-32601` | Method not found | Unknown method, or a method unavailable on that transport.      |
| `-32602` | Invalid params   | The method's params failed schema validation.                   |
| `-32603` | Internal error   | The handler failed or returned a result that failed validation. |
| `-32000` | Request timeout  | A server did not receive a response from asbplayer in time.     |
| `-32001` | No clients       | A server has no connected asbplayer to forward the request to.  |
| `-32002` | Not approved     | An external extension sent a command before being approved.     |

Notifications are never answered, including when handling fails. A request with an unusable `id` receives an error response with `id: null`.

The Go server's HTTP bridge maps these errors to HTTP statuses; see [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
