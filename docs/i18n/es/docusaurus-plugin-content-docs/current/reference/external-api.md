---
sidebar_position: 2
description: Referencia técnica de la interfaz externa de asbplayer y del servidor WebSocket que la implementa.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# API externa {#external-api}

Esta página es una referencia técnica de la interfaz externa de asbplayer. A continuación se describen las formas de llamar a la interfaz:

- El <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>servidor WebSocket incluido</a>. Consulta la [guía](../guides/web-socket-server.md) para saber cómo configurar el servidor WebSocket.
- (Versión 1.23 y posteriores) Una conexión entre extensiones obtenida mediante [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). Consulta la [guía](../guides/external-extensions.md) para saber cómo conectarte a asbplayer desde otra extensión.

## Comandos {#commands}

asbplayer responde a los siguientes comandos, representados como mensajes JSON-RPC. Puedes consultar el esquema OpenRPC [aquí](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
Las extensiones de asbplayer de la versión 1.22 y anteriores admiten el esquema `{ command, messageId, body }` en lugar de `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

De forma predeterminada, crea una tarjeta a partir de los subtítulos de la pestaña activa. Establece `mediaId` en un ID devuelto por [`get-bound-media`](#get-bound-media) para seleccionar un elemento multimedia específico. Si no se encuentra el elemento multimedia o no tiene subtítulos, `published` será `false`.

Cuando `postMineAction` es `2`, `noteId` selecciona la nota de Anki que se actualizará. Si se omite, se actualiza la última nota añadida. `noteId` solo se aplica a los elementos multimedia en streaming y se ignora para los locales.

Cuando `forceCapture` incluye `audio` o `image`, ese contenido se captura en la tarjeta guardada aunque la grabación esté desactivada. Si la captura falla, la tarjeta se guarda igualmente y el código de error aparece en `audio.error` o `image.error` (consulta [`get-mining-history`](#get-mining-history)).
> `mediaId` y `noteId` requieren la versión 1.20.0 o posterior de la extensión.

> `asbplayerCardId` y `forceCapture` requieren la versión 1.24.0 o posterior de la extensión.

### Solicitud {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Ninguna", 1 = "Mostrar ventana de Anki", 2 = "Actualizar última tarjeta", 3 = "Exportar tarjeta", 4 = "Seleccionar tarjetas para actualizar"
            "postMineAction": 1,
            // Pares clave-valor correspondientes a un tipo de nota de Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // ID de elemento multimedia opcional de `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // ID de nota de Anki opcional que se actualiza cuando postMineAction es 2 (solo elementos multimedia en streaming)
            "noteId": 1752856898044,
            // UUID de tarjeta opcional para la tarjeta que se guarda en el historial de minado de asbplayer.
            // Si el ID de tarjeta especificado ya existe en el historial de minado, la tarjeta guardada se reemplaza.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Contenido multimedia que se captura en la tarjeta guardada aunque la grabación esté desactivada.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Respuesta {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Mismo id recibido en la solicitud
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Indica si el comando se publicó correctamente en un cliente de asbplayer
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

De forma predeterminada, carga los archivos en el elemento multimedia de la pestaña activa. Si hay más de un vídeo en la pestaña, muestra el selector de vídeo. Establece `mediaId` en un ID devuelto por [`get-bound-media`](#get-bound-media) para cargar los archivos directamente en ese elemento multimedia.

> `mediaId` requiere la versión 1.23.0 o posterior de la extensión. Las versiones anteriores cargan los archivos en todas las pestañas vinculadas a un vídeo.

### Solicitud {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Nombre del archivo, incluida su extensión
            "name": "some-file.srt",
            // Contenido del archivo codificado en Base64
            "base64": "Zm9vYmFyY..."
        }],
        // ID de elemento multimedia opcional de `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Respuesta {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

De forma predeterminada, cambia la posición del elemento multimedia de la pestaña activa. Establece `mediaId` en un ID devuelto por [`get-bound-media`](#get-bound-media) para seleccionar un elemento multimedia específico.

> `mediaId` requiere la versión 1.20.0 o posterior de la extensión. Para avanzar o retroceder en contenido multimedia local, se requiere la versión 1.23.0 o posterior.

### Solicitud {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //Momento al que saltar, en segundos
        "timestamp": 30.5,
        // ID de elemento multimedia opcional de `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Respuesta {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Requiere la versión 1.20.0 o posterior de la extensión.

Devuelve los elementos multimedia que asbplayer está siguiendo actualmente, tanto `streaming` como `local`.

### Solicitud {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Respuesta {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Identificador del elemento multimedia
            "id": "a1b2c3d4e5f6",
            // Tipo de elemento multimedia: "streaming" o "local"
            "type": "streaming",
            // Título visible del elemento multimedia, si está disponible
            "title": "Title of the Video",
            // Favicon de la pestaña que contiene el elemento multimedia, si está disponible
            "faviconUrl": "https://example.com/favicon.ico",
            // Pistas de subtítulos cargadas actualmente en este elemento multimedia. Vacío si no hay ninguna.
            "loadedSubtitles": [{
                // Número de pista
                "trackNumber": 0,
                // Nombre del archivo de la pista de subtítulos
                "fileName": "subtitles.srt"
            }],
            // Indica si la pestaña del elemento multimedia es la pestaña activa de su ventana
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Requiere la versión 1.24.0 o posterior de la extensión.

Consulta el historial de minado de asbplayer.

### Solicitud {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Filtro opcional que se aplica a la consulta del historial de minado.
        "filter": {
            // IDs de tarjeta opcionales por los que filtrar. Si no se especifican (sin clave cardIds), significa "cualquier ID de tarjeta".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Límite obligatorio
        "limit": 10
    }
}
```

### Respuesta {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Tarjetas obtenidas
        "cards": [
            {
                // ID de tarjeta en el historial de minado de asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Modelo de subtítulo
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Campo URL, si existe
                "url": "https://www.youtube.com/...",
                // Imagen, si existe
                "image": {
                    // Imagen codificada en Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Extensión de la imagen
                    "extension": "webp",
                    // Indicador opcional de que la imagen es animada
                    "animated": true
                },
                // Audio, si existe
                "audio": {
                    // Audio codificado en Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Extensión del audio
                    "extension": "mp3",
                    // Inicio del relleno del audio
                    "paddingStart": 0,
                    // Fin del relleno del audio
                    "paddingEnd": 500,
                    // Velocidad de reproducción
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Requiere la versión 1.20.0 o posterior de la extensión.

Devuelve los subtítulos cargados actualmente para un elemento multimedia. De forma predeterminada, selecciona el elemento multimedia de la pestaña activa; pasa un `mediaId` de [`get-bound-media`](#get-bound-media) para seleccionar un elemento específico.
Devuelve una lista vacía si no se encuentra ningún elemento multimedia coincidente o no hay subtítulos cargados.

### Solicitud {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // ID de elemento multimedia opcional de `get-bound-media`. Si se omite, se usa la pestaña activa.
        "mediaId": "a1b2c3d4e5f6",
        // Números de pista opcionales de `get-bound-media`. Si se omiten, se devuelven todas las pistas cargadas.
        "trackNumbers": [0]
    }
}
```

### Respuesta {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Subtítulos cargados. `start`/`end` están en milisegundos; `track` es el número de la pista cargada.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Requiere la versión 1.25.0 o posterior de la extensión.

Devuelve el estado de reproducción actual de un solo vídeo. De forma predeterminada, selecciona el elemento multimedia de la pestaña activa; pasa un `mediaId` de [`get-bound-media`](#get-bound-media) para seleccionar un elemento multimedia específico.
A diferencia de `get-bound-media`, el estado se lee del vídeo cuando se recibe la solicitud, por lo que se puede consultar periódicamente.
`playbackState` no aparece si no se encuentra ningún elemento multimedia coincidente. Solo para contenido en streaming.

### Solicitud {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // ID de elemento multimedia opcional de `get-bound-media`. De forma predeterminada, se usa la pestaña activa si se omite.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Respuesta {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // No aparece si no se encuentra ningún elemento multimedia coincidente
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Cambia cuando se cargan, reemplazan o borran los subtítulos, o cuando cambia su sincronización.
            // Compara únicamente para comprobar si son iguales.
            "subtitlesRevision": 1795878000000,
            // Hora del reloj (milisegundos desde la época Unix) en la que se leyó `currentTimeMs`
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Devuelve información del cliente de asbplayer, como los protocolos admitidos. Las versiones más recientes de asbplayer admiten JSON-RPC.

### Solicitud {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // ID de solicitud usado para correlacionar la respuesta de sondeo
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Respuesta {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Devuelve el documento OpenRPC de la compilación en ejecución. Úsalo para consultar los nombres actuales de los métodos, los parámetros, los resultados y las etiquetas de transporte en lugar de escribirlos directamente en el código.

### Solicitud {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Respuesta {#rpc-discover-response}

Devuelve el documento OpenRPC que describe los métodos JSON-RPC admitidos. Consulta [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json) para ver el documento completo.

## Códigos de error {#error-codes}

Los errores usan el objeto de error estándar de JSON-RPC:

```javascript
{
    "jsonrpc": "2.0",
    // Mismo id recibido en la solicitud, o null cuando el id de la solicitud no se puede usar
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Detalles adicionales opcionales
        "data": []
    }
}
```

| Código   | Significado      | Notas                                                           |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Error de análisis | El mensaje no es JSON válido.                                    |
| `-32600` | Solicitud no válida | El mensaje no es una solicitud JSON-RPC válida.                  |
| `-32601` | Método no encontrado | Método desconocido o no disponible en ese transporte.       |
| `-32602` | Parámetros no válidos | Los parámetros del método no superaron la validación del esquema. |
| `-32603` | Error interno    | El controlador falló o devolvió un resultado que no superó la validación. |
| `-32000` | Tiempo de espera de la solicitud | El servidor no recibió una respuesta de asbplayer a tiempo. |
| `-32001` | No hay clientes  | No hay ningún asbplayer conectado al servidor al que reenviar la solicitud. |
| `-32002` | No aprobado      | Una extensión externa envió un comando antes de recibir aprobación. |

Las notificaciones nunca reciben respuesta, incluso si falla su procesamiento. Las solicitudes con un `id` no utilizable reciben una respuesta de error con `id: null`.

El puente HTTP del servidor Go asigna estos errores a códigos de estado HTTP; consulta [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
