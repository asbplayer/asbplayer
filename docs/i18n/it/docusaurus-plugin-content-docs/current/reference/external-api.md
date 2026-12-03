---
sidebar_position: 2
description: Riferimento tecnico all'interfaccia esterna di asbplayer e al server WebSocket che la implementa.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# API esterna {#external-api}

Questa pagina è un riferimento tecnico all'interfaccia esterna di asbplayer. Ecco i modi per richiamarla:

- Il <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>server WebSocket preconfigurato</a>. Consulta la [guida](../guides/web-socket-server.md) per configurare il server WebSocket.
- (v1.23 e successive) Tramite una connessione tra estensioni ottenuta con [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). Consulta la [guida](../guides/external-extensions.md) per collegarti ad asbplayer da un'altra estensione.

## Comandi {#commands}

asbplayer risponde ai seguenti comandi, rappresentati come messaggi JSON-RPC. Lo schema OpenRPC è disponibile [qui](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
Le estensioni di asbplayer v1.22 e precedenti supportano lo schema `{ command, messageId, body }` invece di `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

Per impostazione predefinita, estrae il sottotitolo dalla scheda attiva. Imposta `mediaId` su un ID restituito da [`get-bound-media`](#get-bound-media) per selezionare un contenuto specifico. Se il contenuto non viene trovato o non ha sottotitoli, `published` è `false`.

Quando `postMineAction` è `2`, `noteId` seleziona la nota Anki da aggiornare. Se omesso, viene aggiornata l'ultima nota aggiunta. `noteId` si applica solo ai contenuti in streaming e viene ignorato per quelli locali.

Quando `forceCapture` include `audio` o `image`, il relativo contenuto multimediale viene acquisito sulla carta salvata anche se le impostazioni di registrazione sono disattivate. Se l’acquisizione non riesce, la scheda viene comunque salvata e il codice di errore è riportato in `audio.error` o `image.error` (vedi [`get-mining-history`](#get-mining-history)).

> `mediaId` e `noteId` richiedono la versione 1.20.0 o successiva dell'estensione.

> `asbplayerCardId` e `forceCapture` richiedono la versione 1.24.0 o successiva dell’estensione.

### Richiesta {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Nessuno", 1 = "Mostra Dialogo Anki", 2 = "Aggiorna l'ultima carta", 3 = "Esporta carta", 4 = "Seleziona le carte da aggiornare"
            "postMineAction": 1,
            // Coppie chiave-valore corrispondenti a un tipo di nota Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // ID facoltativo del contenuto da `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // ID della nota Anki facoltativo da aggiornare quando postMineAction è 2 (solo contenuti in streaming)
            "noteId": 1752856898044,
            // UUID della carta facoltativo per la carta salvata nella cronologia del mining di asbplayer.
            // Se l'ID della carta specificato esiste già nella cronologia del mining, la carta salvata viene sostituita.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Contenuti da acquisire sulla carta salvata anche quando le impostazioni di registrazione sono disattivate.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Risposta {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Stesso id ricevuto nella richiesta
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Indica se il comando è stato pubblicato correttamente a un client asbplayer
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Per impostazione predefinita, carica i file nel contenuto della scheda attiva; se la scheda contiene più video, mostra il selettore dei video. Imposta `mediaId` su un ID restituito da [`get-bound-media`](#get-bound-media) per caricare i file direttamente nel contenuto corrispondente.

> `mediaId` richiede la versione 1.23.0 o successiva dell'estensione. Le versioni precedenti caricano i file in tutte le schede associate a un video.

### Richiesta {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Nome del file, con la relativa estensione
            "name": "some-file.srt",
            // Contenuto del file codificato in Base64
            "base64": "Zm9vYmFyY..."
        }],
        // ID facoltativo del contenuto da `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Risposta {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Per impostazione predefinita, sposta la riproduzione del contenuto nella scheda attiva. Imposta `mediaId` su un ID restituito da [`get-bound-media`](#get-bound-media) per selezionare un contenuto specifico.

> `mediaId` richiede la versione 1.20.0 o successiva dell'estensione. Per spostare la riproduzione dei contenuti locali è necessaria la versione 1.23.0 o successiva.

### Richiesta {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        // Posizione di riproduzione da raggiungere, in secondi
        "timestamp": 30.5,
        // ID facoltativo del contenuto da `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Risposta {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Richiede la versione 1.20.0 o successiva dell'estensione.

Restituisce i contenuti che asbplayer sta monitorando, sia `streaming` sia `local`.

### Richiesta {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Risposta {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Identificatore del contenuto
            "id": "a1b2c3d4e5f6",
            // Tipo di contenuto: "streaming" o "local"
            "type": "streaming",
            // Titolo visualizzato del contenuto, se disponibile
            "title": "Title of the Video",
            // Favicon della scheda che contiene il contenuto, se disponibile
            "faviconUrl": "https://example.com/favicon.ico",
            // Tracce dei sottotitoli attualmente caricate per questo contenuto. Vuoto se non ne è caricata nessuna.
            "loadedSubtitles": [{
                // Numero di traccia
                "trackNumber": 0,
                // Nome del file della traccia dei sottotitoli
                "fileName": "subtitles.srt"
            }],
            // Indica se la scheda del contenuto è la scheda attiva della sua finestra
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Richiede la versione 1.24.0 o successiva dell’estensione.

Interroga la cronologia del mining di asbplayer.

### Richiesta {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Filtro facoltativo da applicare alla query sulla cronologia del mining.
        "filter": {
            // ID delle carte facoltativi su cui filtrare. Se non specificati (nessuna chiave cardIds), significa "qualsiasi ID carta".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Limite obbligatorio
        "limit": 10
    }
}
```

### Risposta {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Carte recuperate
        "cards": [
            {
                // ID della carta nella cronologia del mining di asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Modello del sottotitolo
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Campo URL, se presente
                "url": "https://www.youtube.com/...",
                // Immagine, se presente
                "image": {
                    // Immagine codificata in Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Estensione dell'immagine
                    "extension": "webp",
                    // Flag facoltativo che indica se l'immagine è animata
                    "animated": true
                },
                // Audio, se presente
                "audio": {
                    // Audio codificato in Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Estensione dell'audio
                    "extension": "mp3",
                    // Inizio del riempimento audio
                    "paddingStart": 0,
                    // Fine del riempimento audio
                    "paddingEnd": 500,
                    // Velocità di riproduzione
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Richiede la versione 1.20.0 o successiva dell'estensione.

Restituisce i sottotitoli attualmente caricati per un contenuto. Per impostazione predefinita, seleziona il contenuto della scheda attiva; passa un `mediaId` ottenuto da [`get-bound-media`](#get-bound-media) per selezionarne uno specifico.
Restituisce un elenco vuoto se non trova contenuti corrispondenti o se non sono caricati sottotitoli.

### Richiesta {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // ID facoltativo del contenuto da `get-bound-media`. Se omesso, usa la scheda attiva.
        "mediaId": "a1b2c3d4e5f6",
        // Numeri di traccia facoltativi restituiti da `get-bound-media`. Se omessi, restituisce tutte le tracce caricate.
        "trackNumbers": [0]
    }
}
```

### Risposta {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Sottotitoli caricati. `start`/`end` sono in millisecondi; `track` è il numero della traccia caricata.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Richiede la versione 1.24.0 o successiva dell’estensione.

Restituisce lo stato di riproduzione corrente di un singolo video. Per impostazione predefinita, riguarda il contenuto multimediale della scheda attiva. Per selezionare un contenuto specifico, passa un `mediaId` restituito da [`get-bound-media`](#get-bound-media).
A differenza di `get-bound-media`, lo stato viene letto dal video quando viene effettuata la richiesta, quindi può essere interrogato periodicamente.
`playbackState` è assente se non viene trovato alcun contenuto multimediale corrispondente. Solo per contenuti in streaming.

### Richiesta {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // ID multimediale facoltativo di `get-bound-media`. Se omesso, viene usata la scheda attiva.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Risposta {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Assente se non viene trovato alcun contenuto multimediale corrispondente
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Cambia quando i sottotitoli vengono caricati, sostituiti o cancellati, oppure quando cambia la loro temporizzazione.
            // Verifica solo se i valori sono uguali.
            "subtitlesRevision": 1795878000000,
            // Ora (millisecondi dall’epoca Unix) in cui è stato letto `currentTimeMs`
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Restituisce informazioni sul client asbplayer, ad esempio i protocolli supportati. Le versioni più recenti di asbplayer supportano JSON-RPC.

### Richiesta {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // ID della richiesta usato per associare la risposta alla verifica
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Risposta {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Restituisce il documento OpenRPC della build in esecuzione. Usalo per scoprire i nomi correnti dei metodi, i parametri, i risultati e i tag di trasporto invece di inserirli direttamente nel codice.

### Richiesta {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Risposta {#rpc-discover-response}

Restituisce il documento OpenRPC che descrive i metodi JSON-RPC supportati. Per il documento completo, consulta [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

## Codici di errore {#error-codes}

Gli errori usano l'oggetto di errore JSON-RPC standard:

```javascript
{
    "jsonrpc": "2.0",
    // Stesso id ricevuto nella richiesta, oppure null se l'id della richiesta non è utilizzabile
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Dettagli aggiuntivi facoltativi
        "data": []
    }
}
```

| Codice   | Significato       | Note                                                            |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Errore di parsing | Il frame non è JSON valido.                                     |
| `-32600` | Richiesta non valida | Il frame non è una richiesta JSON-RPC valida.                |
| `-32601` | Metodo non trovato | Metodo sconosciuto o non disponibile su quel trasporto.       |
| `-32602` | Parametri non validi | I parametri del metodo non hanno superato la convalida dello schema. |
| `-32603` | Errore interno    | Il gestore non ha funzionato o ha restituito un risultato non valido. |
| `-32000` | Timeout richiesta | Un server non ha ricevuto la risposta di asbplayer in tempo.   |
| `-32001` | Nessun client     | Un server non ha client asbplayer a cui inoltrare la richiesta. |
| `-32002` | Non approvato     | Un'estensione esterna ha inviato un comando prima di essere approvata. |

Le notifiche non ricevono mai risposta, neanche se si verifica un errore durante l'elaborazione. Una richiesta con un `id` inutilizzabile riceve una risposta di errore con `id: null`.

Il bridge HTTP del server Go associa questi errori ai codici di stato HTTP; consulta [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
