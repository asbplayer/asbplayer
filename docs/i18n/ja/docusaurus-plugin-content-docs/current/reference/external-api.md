---
sidebar_position: 2
description: asbplayerの外部インターフェースと、それを実装するWebSocketサーバーの技術リファレンスです。
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# 外部API {#external-api}

このページでは、asbplayerの外部インターフェースについて技術的に説明します。インターフェースの呼び出し方法は次のとおりです。

- <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>パッケージに含まれるWebSocketサーバー</a>。WebSocketサーバーのセットアップ方法は[ガイド](../guides/web-socket-server.md)を参照してください。
- （v1.23以降）[browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect)から取得した拡張機能間接続を使用する方法。他の拡張機能からasbplayerに接続する方法は[ガイド](../guides/external-extensions.md)を参照してください。

## コマンド {#commands}

asbplayerはJSON-RPCメッセージで表された次のコマンドに応答します。OpenRPCスキーマは[こちら](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json)で確認できます。

:::info
asbplayer拡張機能v1.22以前では、`{ method, id, params }`ではなく`{ command, messageId, body }`のスキーマをサポートします。
:::

## `mine-subtitle` {#mine-subtitle}

初期状態では、アクティブなタブからカードをマイニングします。特定のメディアを対象にするには、`mediaId`に[`get-bound-media`](#get-bound-media)が返すIDを設定します。メディアが見つからない場合、または字幕がない場合は、`published`が`false`になります。

`postMineAction`が`2`の場合、`noteId`で更新するAnkiノートを選択します。省略すると、最後に追加されたノートが更新されます。`noteId`はストリーミングメディアにのみ適用され、ローカルメディアでは無視されます。

`forceCapture`に`audio`または`image`を指定すると、記録設定がオフでもそのメディアを保存したカードにキャプチャします。キャプチャに失敗してもカードは保存され、エラーコードは`audio.error`または`image.error`に記録されます（[`get-mining-history`](#get-mining-history)を参照）。

> `mediaId`と`noteId`には拡張機能v1.20.0以降が必要です。

> `asbplayerCardId`と`forceCapture`には拡張機能v1.24.0以降が必要です。

### リクエスト {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "何もしない", 1 = "Anki のエクスポートウィンドウを開く", 2 = "最後のカードを更新する", 3 = "カードをエクスポート", 4 = "更新対象のカードを選択"
            "postMineAction": 1,
            // Ankiノートタイプに対応するキーと値のペア
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // `get-bound-media`から取得した省略可能なメディアID
            "mediaId": "a1b2c3d4e5f6",
            // postMineActionが2の場合に更新する省略可能なAnkiノートID（ストリーミングメディアのみ）
            "noteId": 1752856898044,
            // asbplayerのマイニング履歴に保存するカードの省略可能なカードUUID。
            // 指定したカードIDがマイニング履歴にすでに存在する場合、保存済みのカードは置き換えられます。
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // 記録設定がオフでも保存したカードにキャプチャするメディア。
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### レスポンス {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // リクエストで受け取ったものと同じID
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // コマンドがasbplayerクライアントに正常に公開されたかどうか
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

初期状態では、ファイルをアクティブなタブのメディアに読み込みます。タブに動画が複数ある場合は、動画セレクターが表示されます。ファイルを特定のメディアに直接読み込むには、`mediaId`に[`get-bound-media`](#get-bound-media)が返すIDを設定します。

> `mediaId`には拡張機能v1.23.0以降が必要です。それ以前のバージョンでは、動画が紐付いたすべてのタブにファイルが読み込まれます。

### リクエスト {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // 拡張子を含むファイル名
            "name": "some-file.srt",
            // Base64でエンコードされたファイルの内容
            "base64": "Zm9vYmFyY..."
        }],
        // `get-bound-media`から取得した省略可能なメディアID
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### レスポンス {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

初期状態では、アクティブなタブのメディア内をシークします。特定のメディアを対象にするには、`mediaId`に[`get-bound-media`](#get-bound-media)が返すIDを設定します。

> `mediaId`には拡張機能v1.20.0以降が必要です。ローカルメディアのシークには拡張機能v1.23.0以降が必要です。

### リクエスト {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //シークするタイムスタンプ（秒）
        "timestamp": 30.5,
        // `get-bound-media`から取得した省略可能なメディアID
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### レスポンス {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> 拡張機能v1.20.0以降が必要です。

`streaming`と`local`の両方を含む、asbplayerが現在追跡しているメディアを返します。

### リクエスト {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### レスポンス {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // メディアの識別子
            "id": "a1b2c3d4e5f6",
            // メディアの種類: "streaming"または"local"
            "type": "streaming",
            // 利用可能な場合のメディアの表示タイトル
            "title": "Title of the Video",
            // 利用可能な場合のメディアを含むタブのファビコン
            "faviconUrl": "https://example.com/favicon.ico",
            // このメディアに現在読み込まれている字幕トラック。読み込まれていない場合は空です。
            "loadedSubtitles": [{
                // トラック番号
                "trackNumber": 0,
                // 字幕トラックのファイル名
                "fileName": "subtitles.srt"
            }],
            // メディアのタブがそのウィンドウのアクティブなタブかどうか
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> 拡張機能v1.24.0以降が必要です。

asbplayerのマイニング履歴を取得します。

### リクエスト {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // マイニング履歴のクエリに適用する省略可能なフィルター。
        "filter": {
            // 絞り込みに使う省略可能なカードID。指定しない場合（cardIdsキーがない場合）は「任意のカードID」を意味します。
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // 必須の件数上限
        "limit": 10
    }
}
```

### レスポンス {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // 取得したカード
        "cards": [
            {
                // asbplayerのマイニング履歴内のカードID
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // 字幕モデル
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // 存在する場合のURLフィールド
                "url": "https://www.youtube.com/...",
                // 存在する場合の画像
                "image": {
                    // Base64でエンコードされた画像
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // 画像の拡張子
                    "extension": "webp",
                    // 画像がアニメーションかどうかを示す省略可能なフラグ
                    "animated": true
                },
                // 存在する場合の音声
                "audio": {
                    // Base64でエンコードされた音声
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // 音声の拡張子
                    "extension": "mp3",
                    // 音声パディングの開始
                    "paddingStart": 0,
                    // 音声パディングの終了
                    "paddingEnd": 500,
                    // 再生速度
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> 拡張機能v1.20.0以降が必要です。

メディアに現在読み込まれている字幕を返します。初期状態ではアクティブなタブのメディアが対象です。特定のメディアを対象にするには、[`get-bound-media`](#get-bound-media)から取得した`mediaId`を渡します。
一致するメディアが見つからない場合、または字幕が読み込まれていない場合は、空のリストを返します。

### リクエスト {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // `get-bound-media`から取得した省略可能なメディアID。省略するとアクティブなタブが対象になります。
        "mediaId": "a1b2c3d4e5f6",
        // `get-bound-media`から取得した省略可能なトラック番号。省略すると読み込み済みのすべてのトラックを返します。
        "trackNumbers": [0]
    }
}
```

### レスポンス {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // 読み込まれた字幕。`start`/`end`はミリ秒単位、`track`は読み込まれたトラック番号です。
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> 拡張機能 v1.24.0 以降が必要です。

単一の動画の現在の再生状態を返します。デフォルトではアクティブなタブのメディアが対象です。特定のメディアを対象にするには、[`get-bound-media`](#get-bound-media) から取得した `mediaId` を渡します。
`get-bound-media` とは異なり、リクエスト時に動画から状態を読み取るため、ポーリングできます。
一致するメディアが見つからない場合、`playbackState` は含まれません。ストリーミングメディアのみです。

### リクエスト {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // `get-bound-media` のオプションのメディア ID。省略した場合はアクティブなタブが対象です。
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### レスポンス {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じ id
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // 一致するメディアが見つからない場合はありません
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // 字幕の読み込み、置き換え、消去、またはタイミングの変更時に変わります。
            // 等しいかどうかだけを比較してください。
            "subtitlesRevision": 1795878000000,
            // `currentTimeMs` の読み取り時刻（Unix エポックからのミリ秒）
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

サポートされるプロトコルなど、asbplayerクライアントの情報を返します。最新バージョンのasbplayerはJSON-RPCに対応しています。

### リクエスト {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // プローブ応答を関連付けるためのリクエストID
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### レスポンス {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

実行中のビルドのOpenRPCドキュメントを返します。メソッド名、パラメーター、結果、トランスポートタグをコードに固定せず、ここから現在の値を取得できます。

### リクエスト {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### レスポンス {#rpc-discover-response}

サポートされているJSON-RPCメソッドを説明するOpenRPCドキュメントを返します。ドキュメント全体は[`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json)を参照してください。

## エラーコード {#error-codes}

エラーには標準のJSON-RPCエラーオブジェクトを使います。

```javascript
{
    "jsonrpc": "2.0",
    // リクエストで受け取ったものと同じID。リクエストIDが使用できない場合はnull
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // 省略可能な追加の詳細
        "data": []
    }
}
```

| コード     | 意味          | 備考                                                           |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | 解析エラー      | フレームが有効なJSONではありません。                                    |
| `-32600` | 無効なリクエスト  | フレームが有効なJSON-RPCリクエストではありません。                      |
| `-32601` | メソッドが見つからない | 不明なメソッド、またはそのトランスポートで利用できないメソッドです。      |
| `-32602` | 無効なパラメーター   | メソッドのパラメーターがスキーマ検証に失敗しました。                   |
| `-32603` | 内部エラー   | ハンドラーが失敗したか、返された結果が検証に失敗しました。 |
| `-32000` | リクエストのタイムアウト  | サーバーが時間内にasbplayerから応答を受け取りませんでした。     |
| `-32001` | クライアントなし       | リクエストを転送できるasbplayerがサーバーに接続されていません。  |
| `-32002` | 未承認     | 外部拡張機能が承認前にコマンドを送信しました。     |

通知には、処理に失敗した場合も含め、応答は返されません。使用できない`id`を含むリクエストには、`id: null`のエラー応答が返されます。

GoサーバーのHTTPブリッジはこれらのエラーをHTTPステータスに対応付けます。[`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes)を参照してください。
