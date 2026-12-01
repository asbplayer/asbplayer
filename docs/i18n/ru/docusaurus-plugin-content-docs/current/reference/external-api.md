---
sidebar_position: 2
description: Технический справочник по внешнему интерфейсу asbplayer и реализующему его серверу WebSocket.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# Внешний API {#external-api}

На этой странице приведён технический справочник по внешнему интерфейсу asbplayer. Ниже описаны способы вызова интерфейса:

- <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>Готовый сервер WebSocket</a>. Инструкции по его настройке см. в [руководстве](../guides/web-socket-server.md).
- (v1.23 и новее) Соединение между расширениями, полученное через [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). О подключении к asbplayer из другого расширения см. [руководство](../guides/external-extensions.md).

## Команды {#commands}

asbplayer отвечает на следующие команды, передаваемые в виде сообщений JSON-RPC. Схема OpenRPC доступна [здесь](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
Расширения asbplayer версии v1.22 и ниже поддерживают схему `{ command, messageId, body }` вместо `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

По умолчанию майнит из активной вкладки. Чтобы выбрать определённый медиафайл, задайте `mediaId` равным идентификатору, полученному от [`get-bound-media`](#get-bound-media). Если медиафайл не найден или в нём нет субтитров, значение `published` будет `false`.

Если `postMineAction` имеет значение `2`, параметр `noteId` указывает заметку Anki для обновления. Если он не задан, обновляется последняя добавленная заметка. `noteId` используется только для потокового медиа и игнорируется для локальных файлов.

Если `forceCapture` содержит `audio` или `image`, соответствующий материал будет сохранён на карточке даже при выключенной записи. При неудачном захвате карточка всё равно сохранится, а код ошибки будет указан в `audio.error` или `image.error` (см. [`get-mining-history`](#get-mining-history)).

> Для `mediaId` и `noteId` требуется расширение версии v1.20.0 или новее.

> Для `asbplayerCardId` и `forceCapture` требуется расширение версии 1.24.0 или новее.

### Запрос {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Не делать ничего", 1 = "Показать диалоговое окно Anki", 2 = "Обновить последнюю карточку", 3 = "Экспортировать карточку", 4 = "Выбрать карточки для обновления"
            "postMineAction": 1,
            // Пары ключ-значение, соответствующие типу заметки Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // Необязательный идентификатор медиафайла из `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // Необязательный идентификатор заметки Anki для обновления, когда postMineAction равен 2 (только потоковое медиа)
            "noteId": 1752856898044,
            // Необязательный UUID карточки, сохраняемой в истории майнинга asbplayer.
            // Если указанный идентификатор карточки уже есть в истории майнинга, сохранённая карточка заменяется.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Материал для сохранения на карточке даже при выключенных настройках записи.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Ответ {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Тот же идентификатор, что был получен в запросе
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Успешно ли команда опубликована клиенту asbplayer
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

По умолчанию загружает файлы в медиафайл активной вкладки. Если на вкладке несколько видео, показывается их список. Чтобы загрузить файлы в определённый медиафайл, задайте `mediaId` равным идентификатору, полученному от [`get-bound-media`](#get-bound-media).

> Для `mediaId` требуется расширение версии v1.23.0 или новее. В более ранних версиях файлы загружаются во все вкладки с привязанным видео.

### Запрос {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Имя файла, включая расширение
            "name": "some-file.srt",
            // Содержимое файла в кодировке Base64
            "base64": "Zm9vYmFyY..."
        }],
        // Необязательный идентификатор медиафайла из `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Ответ {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

По умолчанию перематывает медиафайл активной вкладки. Чтобы выбрать определённый медиафайл, задайте `mediaId` равным идентификатору, полученному от [`get-bound-media`](#get-bound-media).

> Для `mediaId` требуется расширение версии v1.20.0 или новее. Для перемотки локальных медиафайлов требуется версия v1.23.0 или новее.

### Запрос {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //Время перемотки в секундах
        "timestamp": 30.5,
        // Необязательный идентификатор медиафайла из `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Ответ {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Требуется расширение версии v1.20.0 или новее.

Возвращает медиафайлы, которые сейчас отслеживает asbplayer, включая потоковые (`streaming`) и локальные (`local`).

### Запрос {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Ответ {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Идентификатор медиафайла
            "id": "a1b2c3d4e5f6",
            // Тип медиа: "streaming" или "local"
            "type": "streaming",
            // Отображаемое название медиафайла, если доступно
            "title": "Title of the Video",
            // Favicon вкладки с медиафайлом, если доступен
            "faviconUrl": "https://example.com/favicon.ico",
            // Дорожки субтитров, загруженные сейчас для этого медиафайла. Пусто, если ничего не загружено.
            "loadedSubtitles": [{
                // Номер дорожки
                "trackNumber": 0,
                // Имя файла дорожки субтитров
                "fileName": "subtitles.srt"
            }],
            // Является ли вкладка медиафайла активной вкладкой своего окна
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Требуется расширение версии 1.24.0 или новее.

Запрашивает историю майнинга asbplayer.

### Запрос {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Необязательный фильтр для запроса истории майнинга.
        "filter": {
            // Необязательные идентификаторы карточек для фильтрации. Если не указаны (нет ключа cardIds), значит "любой идентификатор карточки".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Обязательный лимит
        "limit": 10
    }
}
```

### Ответ {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Полученные карточки
        "cards": [
            {
                // Идентификатор карточки в истории майнинга asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Модель субтитров
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Поле URL, если есть
                "url": "https://www.youtube.com/...",
                // Изображение, если есть
                "image": {
                    // Изображение в кодировке Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Расширение изображения
                    "extension": "webp",
                    // Необязательный флаг, указывающий, что изображение анимировано
                    "animated": true
                },
                // Аудио, если есть
                "audio": {
                    // Аудио в кодировке Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Расширение аудио
                    "extension": "mp3",
                    // Начало отступа аудио
                    "paddingStart": 0,
                    // Конец отступа аудио
                    "paddingEnd": 500,
                    // Скорость воспроизведения
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Требуется расширение версии v1.20.0 или новее.

Возвращает субтитры, загруженные для медиафайла. По умолчанию выбирается медиафайл активной вкладки; чтобы указать конкретный файл, передайте `mediaId` из [`get-bound-media`](#get-bound-media).
Если подходящий медиафайл не найден или субтитры не загружены, возвращается пустой список.

### Запрос {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // Необязательный идентификатор медиафайла из `get-bound-media`. По умолчанию активная вкладка, если не указан.
        "mediaId": "a1b2c3d4e5f6",
        // Необязательные номера дорожек из `get-bound-media`. Если не указаны, возвращаются все загруженные дорожки.
        "trackNumbers": [0]
    }
}
```

### Ответ {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Загруженные субтитры. `start`/`end` указаны в миллисекундах; `track` — номер загруженной дорожки.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `client-info` {#client-info}

Возвращает сведения о клиенте asbplayer, например поддерживаемые протоколы. Последние версии asbplayer поддерживают JSON-RPC.

### Запрос {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // Идентификатор запроса для сопоставления ответа-пробы
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Ответ {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Возвращает документ OpenRPC для запущенной сборки. Используйте его, чтобы получить актуальные названия методов, параметры, результаты и метки транспорта, не прописывая их вручную.

### Запрос {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Ответ {#rpc-discover-response}

Возвращает документ OpenRPC с описанием поддерживаемых методов JSON-RPC. Полный документ см. в [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

## Коды ошибок {#error-codes}

Для ошибок используется стандартный объект JSON-RPC:

```javascript
{
    "jsonrpc": "2.0",
    // Тот же идентификатор, что был получен в запросе, или null, если идентификатор запроса непригоден
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Необязательные дополнительные сведения
        "data": []
    }
}
```

| Код | Значение | Примечания |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Ошибка разбора | Сообщение не является допустимым JSON. |
| `-32600` | Недопустимый запрос | Сообщение не является допустимым запросом JSON-RPC. |
| `-32601` | Метод не найден | Неизвестный метод или метод, недоступный для этого транспорта. |
| `-32602` | Недопустимые параметры | Параметры метода не прошли проверку по схеме. |
| `-32603` | Внутренняя ошибка | Обработчик завершился с ошибкой или вернул результат, не прошедший проверку. |
| `-32000` | Истекло время ожидания | Сервер не получил ответ от asbplayer вовремя. |
| `-32001` | Нет клиентов | К серверу не подключён asbplayer, которому можно переслать запрос. |
| `-32002` | Не одобрено | Внешнее расширение отправило команду до получения одобрения. |

На уведомления ответы не отправляются, даже если обработка завершилась ошибкой. На запрос с недопустимым `id` возвращается сообщение об ошибке с `id: null`.

HTTP-мост сервера Go сопоставляет этим ошибкам статусы HTTP; см. [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
