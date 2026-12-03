---
sidebar_position: 2
description: Referência técnica da interface externa do asbplayer e do servidor WebSocket que a implementa.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# API externa {#external-api}

Esta página é uma referência técnica da interface externa do asbplayer. Veja abaixo algumas formas de chamar a interface:

- O <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>servidor WebSocket incluído</a>. Consulte o [guia](../guides/web-socket-server.md) para saber como configurar o servidor WebSocket.
- (v1.23 ou posterior) Usando uma conexão entre extensões obtida por meio de [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). Consulte o [guia](../guides/external-extensions.md) para saber como conectar outra extensão ao asbplayer.

## Comandos {#commands}

O asbplayer responde aos comandos a seguir, representados como mensagens JSON-RPC. O esquema OpenRPC está disponível [aqui](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
As extensões do asbplayer na v1.22 e anteriores aceitam o esquema `{ command, messageId, body }` em vez de `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

Por padrão, minera o conteúdo da aba ativa. Defina `mediaId` como um ID retornado por [`get-bound-media`](#get-bound-media) para selecionar uma mídia específica. Se a mídia não for encontrada ou não tiver legendas, `published` será `false`.

Quando `postMineAction` é `2`, `noteId` seleciona a nota do Anki a ser atualizada. Se omitido, a última nota adicionada será atualizada. `noteId` se aplica somente a mídias em streaming e é ignorado para mídias locais.

Quando `forceCapture` inclui `audio` ou `image`, essa mídia é capturada no card salvo mesmo quando as configurações de gravação estão desativadas. Se a captura falhar, o card ainda será salvo, com o código do erro em `audio.error` ou `image.error` (consulte [`get-mining-history`](#get-mining-history)).

> `mediaId` e `noteId` requerem a extensão v1.20.0 ou posterior.

> `asbplayerCardId` e `forceCapture` exigem a versão 1.24.0 ou posterior da extensão.

### Solicitação {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Nada", 1 = "Mostrar caixa de diálogo do Anki", 2 = "Atualizar último card", 3 = "Exportar cartão", 4 = "Selecionar cartões para atualizar"
            "postMineAction": 1,
            // Pares chave-valor correspondentes a um tipo de nota do Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // ID de mídia opcional de `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // ID de nota do Anki opcional a ser atualizada quando postMineAction é 2 (somente mídia em streaming)
            "noteId": 1752856898044,
            // UUID de cartão opcional para o cartão salvo no histórico de mineração do asbplayer.
            // Se o ID de cartão especificado já existir no histórico de mineração, o cartão salvo será substituído.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Mídia a ser capturada no cartão salvo mesmo quando as configurações de gravação estiverem desativadas.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Resposta {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Mesmo id recebido na solicitação
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Indica se o comando foi publicado com sucesso em um cliente do asbplayer
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Por padrão, carrega os arquivos na mídia da aba ativa. Se a aba tiver mais de um vídeo, mostra o seletor de vídeo. Defina `mediaId` como um ID retornado por [`get-bound-media`](#get-bound-media) para carregar os arquivos diretamente nessa mídia.

> `mediaId` requer a extensão v1.23.0 ou posterior. As versões anteriores carregam os arquivos em todas as abas com um vídeo associado.

### Solicitação {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Nome do arquivo, incluindo a extensão
            "name": "some-file.srt",
            // Conteúdo do arquivo codificado em Base64
            "base64": "Zm9vYmFyY..."
        }],
        // ID de mídia opcional de `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Resposta {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Por padrão, busca na mídia da aba ativa. Defina `mediaId` como um ID retornado por [`get-bound-media`](#get-bound-media) para selecionar uma mídia específica.

> `mediaId` requer a extensão v1.20.0 ou posterior. Para buscar em mídias locais, é necessária a extensão v1.23.0 ou posterior.

### Solicitação {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //O momento, em segundos, para o qual buscar
        "timestamp": 30.5,
        // ID de mídia opcional de `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Resposta {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Requer a extensão v1.20.0 ou posterior.

Retorna a mídia que o asbplayer está acompanhando no momento, incluindo mídias `streaming` e `local`.

### Solicitação {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Resposta {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Identificador da mídia
            "id": "a1b2c3d4e5f6",
            // Tipo de mídia: "streaming" ou "local"
            "type": "streaming",
            // Título exibido da mídia, se disponível
            "title": "Title of the Video",
            // Favicon da aba que contém a mídia, se disponível
            "faviconUrl": "https://example.com/favicon.ico",
            // Faixas de legendas carregadas no momento para esta mídia. Vazio se nenhuma estiver carregada.
            "loadedSubtitles": [{
                // Número da faixa
                "trackNumber": 0,
                // Nome do arquivo da faixa de legendas
                "fileName": "subtitles.srt"
            }],
            // Indica se a aba da mídia é a aba ativa da janela
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Requer a versão 1.24.0 ou posterior da extensão.

Consulta o histórico de mineração do asbplayer.

### Solicitação {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Filtro opcional aplicado à consulta do histórico de mineração.
        "filter": {
            // IDs de cartão opcionais para filtrar. Se não especificado (sem a chave cardIds), significa "qualquer ID de cartão".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Limite obrigatório
        "limit": 10
    }
}
```

### Resposta {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Cartões obtidos
        "cards": [
            {
                // ID do cartão no histórico de mineração do asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Modelo de legenda
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Campo URL, se presente
                "url": "https://www.youtube.com/...",
                // Imagem, se presente
                "image": {
                    // Imagem codificada em Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Extensão da imagem
                    "extension": "webp",
                    // Indicador opcional de que a imagem é animada
                    "animated": true
                },
                // Áudio, se presente
                "audio": {
                    // Áudio codificado em Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Extensão do áudio
                    "extension": "mp3",
                    // Início do preenchimento do áudio
                    "paddingStart": 0,
                    // Fim do preenchimento do áudio
                    "paddingEnd": 500,
                    // Taxa de reprodução
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Requer a extensão v1.20.0 ou posterior.

Retorna as legendas carregadas no momento para uma mídia. Por padrão, seleciona a mídia da aba ativa; passe um `mediaId` de [`get-bound-media`](#get-bound-media) para selecionar uma mídia específica.
Retorna uma lista vazia se nenhuma mídia correspondente for encontrada ou se nenhuma legenda estiver carregada.

### Solicitação {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // ID de mídia opcional de `get-bound-media`. Usa a aba ativa quando omitido.
        "mediaId": "a1b2c3d4e5f6",
        // Números de faixa opcionais de `get-bound-media`. Retorna todas as faixas carregadas quando omitido.
        "trackNumbers": [0]
    }
}
```

### Resposta {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Legendas carregadas. `start`/`end` estão em milissegundos; `track` é o número da faixa carregada.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Requer a versão 1.24.0 ou posterior da extensão.

Retorna o estado atual de reprodução de um único vídeo. Por padrão, usa a mídia da guia ativa. Para selecionar uma mídia específica, passe um `mediaId` retornado por [`get-bound-media`](#get-bound-media).
Ao contrário de `get-bound-media`, o estado é lido do vídeo quando a solicitação é feita, então pode ser consultado periodicamente.
`playbackState` não aparece quando nenhuma mídia correspondente é encontrada. Somente para mídia em streaming.

### Solicitação {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // ID de mídia opcional de `get-bound-media`. Se omitido, usa a guia ativa.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Resposta {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Ausente quando nenhuma mídia correspondente é encontrada
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Muda quando as legendas são carregadas, substituídas ou removidas, ou quando a sincronização muda.
            // Compare apenas para verificar igualdade.
            "subtitlesRevision": 1795878000000,
            // Horário (milissegundos desde a época Unix) em que `currentTimeMs` foi lido
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Retorna informações do cliente asbplayer, como os protocolos compatíveis. As versões mais recentes do asbplayer aceitam JSON-RPC.

### Solicitação {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // ID da solicitação usado para correlacionar a resposta da sondagem
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Resposta {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Retorna o documento OpenRPC da compilação em execução. Use-o para descobrir os nomes atuais dos métodos, parâmetros, resultados e rótulos de transporte em vez de codificá-los diretamente.

### Solicitação {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Resposta {#rpc-discover-response}

Retorna o documento OpenRPC com a descrição dos métodos JSON-RPC compatíveis. Consulte [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json) para ver o documento completo.

## Códigos de erro {#error-codes}

Os erros usam o objeto de erro JSON-RPC padrão:

```javascript
{
    "jsonrpc": "2.0",
    // Mesmo id recebido na solicitação, ou null quando o id da solicitação não pode ser usado
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Detalhes adicionais opcionais
        "data": []
    }
}
```

| Código   | Significado      | Observações                                                     |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Erro de análise  | O quadro não é um JSON válido.                                  |
| `-32600` | Solicitação inválida | O quadro não é uma solicitação JSON-RPC válida.             |
| `-32601` | Método não encontrado | Método desconhecido ou indisponível nesse transporte.       |
| `-32602` | Parâmetros inválidos | Os parâmetros do método não passaram na validação do esquema. |
| `-32603` | Erro interno     | O manipulador falhou ou retornou um resultado que não passou na validação. |
| `-32000` | Tempo limite da solicitação | Um servidor não recebeu uma resposta do asbplayer a tempo. |
| `-32001` | Nenhum cliente   | Nenhum asbplayer está conectado ao servidor para encaminhar a solicitação. |
| `-32002` | Não aprovado     | Uma extensão externa enviou um comando antes de ser aprovada. |

Notificações nunca recebem resposta, inclusive quando o processamento falha. Uma solicitação com um `id` inutilizável recebe uma resposta de erro com `id: null`.

A ponte HTTP do servidor Go converte esses erros em códigos de status HTTP; consulte [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
