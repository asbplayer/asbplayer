---
sidebar_position: 2
description: Dokumentacja techniczna interfejsu zewnętrznego asbplayera i serwera WebSocket, który go udostępnia.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# Zewnętrzne API {#external-api}

Ta strona zawiera dokumentację techniczną interfejsu zewnętrznego asbplayera. Interfejsu można używać na następujące sposoby:

- Za pomocą <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>dołączonego serwera WebSocket</a>. Instrukcję konfiguracji znajdziesz w [przewodniku](../guides/web-socket-server.md).
- (Od wersji v1.23) Za pomocą połączenia między rozszerzeniami uzyskanego przez [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). Zobacz [przewodnik](../guides/external-extensions.md), aby dowiedzieć się, jak połączyć się z asbplayerem z innego rozszerzenia.

## Polecenia {#commands}

asbplayer obsługuje poniższe polecenia, przekazywane jako komunikaty JSON-RPC. Schemat OpenRPC znajduje się [tutaj](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
Rozszerzenia asbplayer w wersji v1.22 i starszych obsługują schemat `{ command, messageId, body }` zamiast `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

Domyślnie tworzy fiszkę z napisów na aktywnej karcie. Ustaw `mediaId` na identyfikator zwrócony przez [`get-bound-media`](#get-bound-media), aby wskazać konkretne multimedia. Jeśli multimedia nie zostaną znalezione lub nie mają napisów, `published` przyjmuje wartość `false`.

Gdy `postMineAction` ma wartość `2`, `noteId` wskazuje notatkę Anki do zaktualizowania. Jeśli go nie podano, aktualizowana jest ostatnio dodana notatka. `noteId` dotyczy tylko multimediów strumieniowych i jest ignorowane dla lokalnych.

Jeśli `forceCapture` zawiera `audio` lub `image`, te multimedia zostaną dodane do zapisanej karty nawet wtedy, gdy ustawienia nagrywania są wyłączone. Nieudana próba przechwycenia również zapisuje kartę, a kod błędu znajduje się w `audio.error` lub `image.error` (zob. [`get-mining-history`](#get-mining-history)).

> `mediaId` i `noteId` wymagają rozszerzenia w wersji v1.20.0 lub nowszej.

> `asbplayerCardId` i `forceCapture` wymagają rozszerzenia w wersji 1.24.0 lub nowszej.

### Żądanie {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Nic nie rób", 1 = "Pokaż okno dialogowe Anki", 2 = "Zaktualizuj ostatnią kartę", 3 = "Wyeksportuj kartę", 4 = "Wybierz karty do aktualizacji"
            "postMineAction": 1,
            // Pary klucz-wartość odpowiadające typowi notatki Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // Opcjonalny identyfikator multimediów z `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // Opcjonalny identyfikator notatki Anki do aktualizacji, gdy postMineAction wynosi 2 (tylko multimedia strumieniowe)
            "noteId": 1752856898044,
            // Opcjonalny UUID karty zapisywanej w historii wydobywania asbplayera.
            // Jeśli podany identyfikator karty już istnieje w historii wydobywania, zapisana karta zostaje zastąpiona.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Multimedia do zapisania na karcie nawet przy wyłączonych ustawieniach nagrywania.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Odpowiedź {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Ten sam identyfikator, który otrzymano w żądaniu
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Czy polecenie zostało pomyślnie opublikowane w kliencie asbplayera
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Domyślnie wczytuje pliki do multimediów na aktywnej karcie. Jeśli karta zawiera więcej niż jedno wideo, wyświetla selektor wideo. Ustaw `mediaId` na identyfikator zwrócony przez [`get-bound-media`](#get-bound-media), aby wczytać pliki bezpośrednio do wybranych multimediów.

> `mediaId` wymaga rozszerzenia w wersji v1.23.0 lub nowszej. Starsze wersje wczytują pliki na każdej karcie z przypisanym wideo.

### Żądanie {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Nazwa pliku wraz z rozszerzeniem
            "name": "some-file.srt",
            // Zawartość pliku zakodowana w Base64
            "base64": "Zm9vYmFyY..."
        }],
        // Opcjonalny identyfikator multimediów z `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Odpowiedź {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Domyślnie przewija multimedia na aktywnej karcie. Ustaw `mediaId` na identyfikator zwrócony przez [`get-bound-media`](#get-bound-media), aby wskazać konkretne multimedia.

> `mediaId` wymaga rozszerzenia w wersji v1.20.0 lub nowszej. Przewijanie lokalnych multimediów wymaga wersji v1.23.0 lub nowszej.

### Żądanie {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //Czas przewijania w sekundach
        "timestamp": 30.5,
        // Opcjonalny identyfikator multimediów z `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Odpowiedź {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Wymaga rozszerzenia w wersji v1.20.0 lub nowszej.

Zwraca multimedia śledzone obecnie przez asbplayera, zarówno `streaming`, jak i `local`.

### Żądanie {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Odpowiedź {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Identyfikator multimediów
            "id": "a1b2c3d4e5f6",
            // Typ multimediów: "streaming" lub "local"
            "type": "streaming",
            // Wyświetlany tytuł multimediów, jeśli dostępny
            "title": "Title of the Video",
            // Favicon karty zawierającej multimedia, jeśli dostępny
            "faviconUrl": "https://example.com/favicon.ico",
            // Ścieżki napisów wczytane obecnie dla tych multimediów. Puste, jeśli nie wczytano żadnych.
            "loadedSubtitles": [{
                // Numer ścieżki
                "trackNumber": 0,
                // Nazwa pliku ścieżki napisów
                "fileName": "subtitles.srt"
            }],
            // Czy karta multimediów jest aktywną kartą swojego okna
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Wymaga rozszerzenia w wersji 1.24.0 lub nowszej.

Pobiera historię wydobywania asbplayera.

### Żądanie {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Opcjonalny filtr stosowany do zapytania o historię wydobywania.
        "filter": {
            // Opcjonalne identyfikatory kart do filtrowania. Jeśli ich nie podano (brak klucza cardIds), oznacza to "dowolny identyfikator karty".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Wymagany limit
        "limit": 10
    }
}
```

### Odpowiedź {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Pobrane karty
        "cards": [
            {
                // Identyfikator karty w historii wydobywania asbplayera
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Model napisów
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Pole URL, jeśli występuje
                "url": "https://www.youtube.com/...",
                // Obraz, jeśli występuje
                "image": {
                    // Obraz zakodowany w Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Rozszerzenie obrazu
                    "extension": "webp",
                    // Opcjonalna flaga informująca, że obraz jest animowany
                    "animated": true
                },
                // Dźwięk, jeśli występuje
                "audio": {
                    // Dźwięk zakodowany w Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Rozszerzenie dźwięku
                    "extension": "mp3",
                    // Początek dopełnienia dźwięku
                    "paddingStart": 0,
                    // Koniec dopełnienia dźwięku
                    "paddingEnd": 500,
                    // Szybkość odtwarzania
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Wymaga rozszerzenia w wersji v1.20.0 lub nowszej.

Zwraca napisy wczytane obecnie do multimediów. Domyślnie dotyczy multimediów na aktywnej karcie; przekaż `mediaId` z [`get-bound-media`](#get-bound-media), aby wskazać konkretne multimedia.
Jeśli nie znaleziono pasujących multimediów lub nie wczytano napisów, zwracana jest pusta lista.

### Żądanie {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // Opcjonalny identyfikator multimediów z `get-bound-media`. Domyślnie aktywna karta, jeśli go pominięto.
        "mediaId": "a1b2c3d4e5f6",
        // Opcjonalne numery ścieżek z `get-bound-media`. Jeśli je pominięto, zwracane są wszystkie wczytane ścieżki.
        "trackNumbers": [0]
    }
}
```

### Odpowiedź {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Wczytane napisy. `start`/`end` podano w milisekundach; `track` to numer wczytanej ścieżki.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Wymaga rozszerzenia w wersji 1.25.0 lub nowszej.

Zwraca bieżący stan odtwarzania pojedynczego filmu. Domyślnie dotyczy on multimediów z aktywnej karty. Aby wskazać konkretne multimedia, przekaż `mediaId` zwrócone przez [`get-bound-media`](#get-bound-media).
W przeciwieństwie do `get-bound-media` stan jest odczytywany z filmu w chwili otrzymania żądania, więc można go odpytywać.
Pole `playbackState` nie występuje, jeśli nie znaleziono pasujących multimediów. Tylko multimedia strumieniowe.

### Żądanie {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // Opcjonalny identyfikator multimediów z `get-bound-media`. W razie pominięcia dotyczy aktywnej karty.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Odpowiedź {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // To samo id co w żądaniu
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Brak, jeśli nie znaleziono pasujących multimediów
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Zmienia się po wczytaniu, zastąpieniu lub usunięciu napisów albo zmianie ich synchronizacji.
            // Porównuj wyłącznie pod kątem równości.
            "subtitlesRevision": 1795878000000,
            // Czas zegarowy (milisekundy od epoki Uniksa), w którym odczytano `currentTimeMs`
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Zwraca informacje o kliencie asbplayer, takie jak obsługiwane protokoły. Najnowsze wersje asbplayera obsługują JSON-RPC.

### Żądanie {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // Identyfikator żądania służący do powiązania odpowiedzi sondy
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Odpowiedź {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Zwraca dokument OpenRPC dla uruchomionej kompilacji. Użyj go, aby poznać bieżące nazwy metod, parametry, wyniki i tagi transportu, zamiast wpisywać je na stałe.

### Żądanie {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Odpowiedź {#rpc-discover-response}

Zwraca dokument OpenRPC opisujący obsługiwane metody JSON-RPC. Pełny dokument znajdziesz w pliku [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

## Kody błędów {#error-codes}

Błędy używają standardowego obiektu błędu JSON-RPC:

```javascript
{
    "jsonrpc": "2.0",
    // Ten sam identyfikator, który otrzymano w żądaniu, lub null, gdy identyfikator żądania jest nieużyteczny
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Opcjonalne dodatkowe szczegóły
        "data": []
    }
}
```

| Kod      | Znaczenie        | Uwagi                                                           |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Błąd parsowania | Ramka nie zawiera prawidłowego JSON-a.                         |
| `-32600` | Nieprawidłowe żądanie | Ramka nie jest prawidłowym żądaniem JSON-RPC.             |
| `-32601` | Nie znaleziono metody | Nieznana metoda lub metoda niedostępna w tym transporcie. |
| `-32602` | Nieprawidłowe parametry | Parametry metody nie przeszły walidacji schematu.       |
| `-32603` | Błąd wewnętrzny | Obsługa żądania nie powiodła się lub zwróciła wynik, który nie przeszedł walidacji. |
| `-32000` | Przekroczono limit czasu żądania | Serwer nie otrzymał na czas odpowiedzi od asbplayera. |
| `-32001` | Brak klientów | Serwer nie ma połączonego klienta asbplayer, któremu mógłby przekazać żądanie. |
| `-32002` | Brak zgody | Zewnętrzne rozszerzenie wysłało polecenie przed uzyskaniem zgody. |

Powiadomienia nigdy nie otrzymują odpowiedzi, nawet jeśli ich obsługa się nie powiedzie. Żądanie z nieprawidłowym `id` otrzymuje odpowiedź o błędzie z `id: null`.

Mostek HTTP serwera Go mapuje te błędy na kody statusu HTTP; zobacz [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
