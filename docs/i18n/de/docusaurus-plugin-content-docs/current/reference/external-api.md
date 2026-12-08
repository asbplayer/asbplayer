---
sidebar_position: 2
description: Technische Referenz zur externen Schnittstelle von asbplayer und dem WebSocket-Server, der sie bereitstellt.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# Externe API {#external-api}

Diese Seite ist als technische Referenz zur externen Schnittstelle von asbplayer gedacht. Die Schnittstelle kann auf folgende Weise aufgerufen werden:

- Der <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>mitgelieferte WebSocket-Server</a>. Eine Anleitung zum Einrichten des WebSocket-Servers finden Sie im [Leitfaden](../guides/web-socket-server.md).
- (Ab Version 1.23) Über eine Erweiterungsverbindung, die mit [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect) hergestellt wird. Im [Leitfaden](../guides/external-extensions.md) erfahren Sie, wie Sie asbplayer von einer anderen Erweiterung aus verbinden.

## Befehle {#commands}

asbplayer verarbeitet die folgenden Befehle, die als JSON-RPC-Nachrichten dargestellt werden. Das OpenRPC-Schema finden Sie [hier](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
asbplayer-Erweiterungen bis einschließlich Version 1.22 unterstützen anstelle von `{ method, id, params }` das Schema `{ command, messageId, body }`.
:::

## `mine-subtitle` {#mine-subtitle}

Standardmäßig wird der Inhalt im aktiven Tab ausgewertet. Setzen Sie `mediaId` auf eine von [`get-bound-media`](#get-bound-media) zurückgegebene ID, um ein bestimmtes Medium auszuwählen. Wird das Medium nicht gefunden oder enthält es keine Untertitel, ist `published` gleich `false`.

Wenn `postMineAction` den Wert `2` hat, legt `noteId` fest, welche Anki-Notiz aktualisiert wird. Wird der Wert weggelassen, wird die zuletzt hinzugefügte Notiz aktualisiert. `noteId` gilt nur für Streaming-Medien und wird bei lokalen Medien ignoriert.

Wenn `forceCapture` `audio` oder `image` enthält, werden diese Medien auch dann auf der gespeicherten Karte erfasst, wenn die Aufnahmeeinstellungen deaktiviert sind. Auch bei fehlgeschlagener Aufnahme wird die Karte gespeichert; der Fehlercode steht dann in `audio.error` oder `image.error` (siehe [`get-mining-history`](#get-mining-history)).

> `mediaId` und `noteId` erfordern Version 1.20.0 oder höher der Erweiterung.

> `asbplayerCardId` und `forceCapture` erfordern Erweiterungsversion 1.24.0 oder höher.

### Anfrage {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Keine", 1 = "Anki Dialog anzeigen", 2 = "Letzte Karte aktualisieren", 3 = "Karte exportieren", 4 = "Karten zum Aktualisieren auswählen"
            "postMineAction": 1,
            // Schlüssel-Wert-Paare, die einem Anki-Notiztyp entsprechen
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // Optionale Medien-ID aus `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // Optionale Anki-Notiz-ID, die bei postMineAction 2 aktualisiert wird (nur Streaming-Medien)
            "noteId": 1752856898044,
            // Optionale Karten-UUID für die Karte, die im Mining-Verlauf von asbplayer gespeichert wird.
            // Existiert die angegebene Karten-ID bereits im Mining-Verlauf, wird die gespeicherte Karte ersetzt.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Medien, die auch bei deaktivierten Aufnahmeeinstellungen auf der gespeicherten Karte erfasst werden.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Antwort {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Dieselbe ID wie in der Anfrage
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Ob der Befehl erfolgreich an einen asbplayer-Client gesendet wurde
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Lädt die Dateien standardmäßig in das Medium des aktiven Tabs. Enthält der Tab mehrere Videos, wird die Videoauswahl angezeigt. Setzen Sie `mediaId` auf eine von [`get-bound-media`](#get-bound-media) zurückgegebene ID, um die Dateien direkt in dieses Medium zu laden.

> `mediaId` erfordert Version 1.23.0 oder höher der Erweiterung. Ältere Versionen laden die Dateien in jeden Tab mit einem zugeordneten Video.

### Anfrage {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Name der Datei einschließlich ihrer Erweiterung
            "name": "some-file.srt",
            // Base64-kodierter Dateiinhalt
            "base64": "Zm9vYmFyY..."
        }],
        // Optionale Medien-ID aus `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Antwort {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Spult standardmäßig im Medium des aktiven Tabs. Setzen Sie `mediaId` auf eine von [`get-bound-media`](#get-bound-media) zurückgegebene ID, um ein bestimmtes Medium auszuwählen.

> `mediaId` erfordert Version 1.20.0 oder höher der Erweiterung. Das Spulen in lokalen Medien erfordert Version 1.23.0 oder höher.

### Anfrage {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        // Zeitstempel, zu dem gesprungen werden soll, in Sekunden
        "timestamp": 30.5,
        // Optionale Medien-ID aus `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Antwort {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Requires extension v1.20.0+

Gibt die Medien zurück, die asbplayer derzeit verfolgt, einschließlich `streaming`- und `local`-Medien.

### Anfrage {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Antwort {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Bezeichner für das Medium
            "id": "a1b2c3d4e5f6",
            // Medientyp: "streaming" oder "local"
            "type": "streaming",
            // Anzeigetitel des Mediums, falls verfügbar
            "title": "Title of the Video",
            // Favicon des Tabs, der das Medium enthält, falls verfügbar
            "faviconUrl": "https://example.com/favicon.ico",
            // Derzeit für dieses Medium geladene Untertitelspuren. Leer, wenn keine geladen sind.
            "loadedSubtitles": [{
                // Spurnummer
                "trackNumber": 0,
                // Dateiname der Untertitelspur
                "fileName": "subtitles.srt"
            }],
            // Ob der Tab des Mediums der aktive Tab seines Fensters ist
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Erfordert Erweiterungsversion 1.24.0 oder höher.

Ruft den Mining-Verlauf von asbplayer ab.

### Anfrage {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Optionaler Filter für die Abfrage des Mining-Verlaufs.
        "filter": {
            // Optionale Karten-IDs zum Filtern. Ohne Angabe (kein cardIds-Schlüssel) bedeutet "jede Karten-ID".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Erforderliches Limit
        "limit": 10
    }
}
```

### Antwort {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Abgerufene Karten
        "cards": [
            {
                // Karten-ID im Mining-Verlauf von asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Untertitelmodell
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // URL-Feld, falls vorhanden
                "url": "https://www.youtube.com/...",
                // Bild, falls vorhanden
                "image": {
                    // Base64-kodiertes Bild
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Bilddateiendung
                    "extension": "webp",
                    // Optionales Flag, das angibt, ob das Bild animiert ist
                    "animated": true
                },
                // Audio, falls vorhanden
                "audio": {
                    // Base64-kodiertes Audio
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Audiodateiendung
                    "extension": "mp3",
                    // Beginn der Audio-Auffüllung
                    "paddingStart": 0,
                    // Ende der Audio-Auffüllung
                    "paddingEnd": 500,
                    // Wiedergabegeschwindigkeit
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Requires extension v1.20.0+

Gibt die Untertitel zurück, die derzeit für ein Medium geladen sind. Standardmäßig gilt die Anfrage für das Medium des aktiven Tabs. Geben Sie eine `mediaId` aus [`get-bound-media`](#get-bound-media) an, um ein bestimmtes Medium auszuwählen.
Wenn kein passendes Medium gefunden wurde oder keine Untertitel geladen sind, wird eine leere Liste zurückgegeben.

### Anfrage {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // Optionale Medien-ID aus `get-bound-media`. Ohne Angabe wird der aktive Tab verwendet.
        "mediaId": "a1b2c3d4e5f6",
        // Optionale Spurnummern aus `get-bound-media`. Ohne Angabe werden alle geladenen Spuren zurückgegeben.
        "trackNumbers": [0]
    }
}
```

### Antwort {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Geladene Untertitel. `start`/`end` sind in Millisekunden; `track` ist die Nummer der geladenen Spur.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Erfordert Erweiterung v1.25.0 oder höher.

Gibt den aktuellen Wiedergabestatus eines einzelnen Videos zurück. Standardmäßig wird das Medium des aktiven Tabs abgefragt. Um ein bestimmtes Medium abzufragen, übergib eine `mediaId` aus [`get-bound-media`](#get-bound-media).
Anders als bei `get-bound-media` wird der Status bei Eingang der Anfrage direkt aus dem Video ausgelesen und kann daher regelmäßig abgefragt werden.
`playbackState` fehlt, wenn kein passendes Medium gefunden wird. Nur für Streaming-Medien.

### Anfrage {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // Optionale Medien-ID aus `get-bound-media`. Ohne Angabe wird der aktive Tab abgefragt.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Antwort {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe id wie in der Anfrage
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Fehlt, wenn kein passendes Medium gefunden wird
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Ändert sich, wenn Untertitel geladen, ersetzt oder entfernt werden oder sich ihre Zeitangaben ändern.
            // Nur auf Gleichheit prüfen.
            "subtitlesRevision": 1795878000000,
            // Uhrzeit (Millisekunden seit der Unix-Epoche), zu der `currentTimeMs` ausgelesen wurde
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Gibt Informationen zum asbplayer-Client zurück, etwa die unterstützten Protokolle. Die neuesten asbplayer-Versionen unterstützen JSON-RPC.

### Anfrage {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // Anfrage-ID, mit der die Antwort auf die Abfrage zugeordnet wird
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Antwort {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Gibt das OpenRPC-Dokument des laufenden Builds zurück. Ermitteln Sie damit die aktuellen Methodennamen, Parameter, Ergebnisse und Transport-Tags, statt diese fest zu codieren.

### Anfrage {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Antwort {#rpc-discover-response}

Gibt das OpenRPC-Dokument mit den unterstützten JSON-RPC-Methoden zurück. Das vollständige Dokument finden Sie unter [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

## Fehlercodes {#error-codes}

Fehler verwenden das standardmäßige JSON-RPC-Fehlerobjekt:

```javascript
{
    "jsonrpc": "2.0",
    // Dieselbe ID wie in der Anfrage oder null, wenn die Anfrage-ID unbrauchbar ist
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Optionale zusätzliche Details
        "data": []
    }
}
```

| Code     | Bedeutung        | Hinweise                                                        |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Parsefehler      | Der Frame enthält kein gültiges JSON.                           |
| `-32600` | Ungültige Anfrage | Der Frame ist keine gültige JSON-RPC-Anfrage.                   |
| `-32601` | Methode nicht gefunden | Unbekannte Methode oder eine auf diesem Transport nicht verfügbare Methode. |
| `-32602` | Ungültige Parameter | Die Parameter der Methode haben die Schemaüberprüfung nicht bestanden. |
| `-32603` | Interner Fehler  | Der Handler ist fehlgeschlagen oder hat ein Ergebnis zurückgegeben, das die Überprüfung nicht bestanden hat. |
| `-32000` | Zeitüberschreitung | Ein Server hat nicht rechtzeitig eine Antwort von asbplayer erhalten. |
| `-32001` | Keine Clients    | Ein Server hat keine verbundene asbplayer-Instanz, an die er die Anfrage weiterleiten kann. |
| `-32002` | Nicht genehmigt  | Eine externe Erweiterung hat vor ihrer Genehmigung einen Befehl gesendet. |

Benachrichtigungen erhalten nie eine Antwort, auch dann nicht, wenn ihre Verarbeitung fehlschlägt. Eine Anfrage mit einer nicht verwendbaren `id` erhält eine Fehlerantwort mit `id: null`.

Die HTTP-Brücke des Go-Servers ordnet diese Fehler HTTP-Statuscodes zu. Siehe [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
