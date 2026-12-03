---
sidebar_position: 2
description: Référence technique de l’interface externe d’asbplayer et du serveur WebSocket qui la met en œuvre.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# API externe {#external-api}

Cette page est une référence technique sur l’interface externe d’asbplayer. Voici les différentes manières d’appeler cette interface :

- Le <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>serveur WebSocket fourni</a>. Consultez le [guide](../guides/web-socket-server.md) pour savoir comment configurer le serveur WebSocket.
- (v1.23 et ultérieures) Une connexion entre extensions obtenue avec [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). Consultez le [guide](../guides/external-extensions.md) pour savoir comment connecter asbplayer à une autre extension.

## Commandes {#commands}

asbplayer répond aux commandes suivantes, représentées sous forme de messages JSON-RPC. Vous trouverez le schéma OpenRPC [ici](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
Les extensions asbplayer en version 1.22 et antérieures utilisent le schéma `{ command, messageId, body }` plutôt que `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

Par défaut, cette commande extrait le sous-titre de l’onglet actif. Définissez `mediaId` sur un identifiant renvoyé par [`get-bound-media`](#get-bound-media) pour cibler un média précis. Si le média est introuvable ou ne contient aucun sous-titre, `published` vaut `false`.

Lorsque `postMineAction` vaut `2`, `noteId` désigne la note Anki à mettre à jour. Si ce paramètre est omis, la dernière note ajoutée est mise à jour. `noteId` ne concerne que les médias en streaming et est ignoré pour les médias locaux.

Lorsque `forceCapture` contient `audio` ou `image`, ce média est capturé sur la carte enregistrée même si les paramètres d’enregistrement sont désactivés. En cas d’échec de la capture, la carte est tout de même enregistrée et le code d’erreur apparaît dans `audio.error` ou `image.error` (voir [`get-mining-history`](#get-mining-history)).

> `mediaId` et `noteId` nécessitent la version 1.20.0 ou ultérieure de l’extension.

> `asbplayerCardId` et `forceCapture` nécessitent la version 1.24.0 ou ultérieure de l’extension.

### Requête {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Néant", 1 = "Afficher la boîte de dialogue Anki", 2 = "Mettre à jour la dernière carte", 3 = "Exporter la carte", 4 = "Sélectionner les cartes à mettre à jour"
            "postMineAction": 1,
            // Paires clé-valeur correspondant à un type de note Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // Identifiant de média facultatif renvoyé par `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // Identifiant de note Anki facultatif à mettre à jour quand postMineAction vaut 2 (médias en streaming uniquement)
            "noteId": 1752856898044,
            // UUID de carte facultatif pour la carte enregistrée dans l’historique de mining d’asbplayer.
            // Si l’identifiant de carte indiqué existe déjà dans l’historique de mining, la carte enregistrée est remplacée.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Médias à capturer sur la carte enregistrée même lorsque les paramètres d’enregistrement sont désactivés.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Réponse {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Même id que dans la requête
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Indique si la commande a été publiée avec succès vers un client asbplayer
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Par défaut, cette commande charge les fichiers dans le média de l’onglet actif et affiche le sélecteur vidéo si l’onglet contient plusieurs vidéos. Définissez `mediaId` sur un identifiant renvoyé par [`get-bound-media`](#get-bound-media) pour charger les fichiers directement dans ce média.

> `mediaId` nécessite la version 1.23.0 ou ultérieure de l’extension. Les versions précédentes chargent les fichiers dans tous les onglets associés à une vidéo.

### Requête {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Nom du fichier, extension comprise
            "name": "some-file.srt",
            // Contenu du fichier encodé en Base64
            "base64": "Zm9vYmFyY..."
        }],
        // Identifiant de média facultatif renvoyé par `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Réponse {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Par défaut, cette commande déplace la lecture dans le média de l’onglet actif. Définissez `mediaId` sur un identifiant renvoyé par [`get-bound-media`](#get-bound-media) pour cibler un média précis.

> `mediaId` nécessite la version 1.20.0 ou ultérieure de l’extension. Le déplacement dans un média local nécessite la version 1.23.0 ou ultérieure.

### Requête {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        // Position de lecture à atteindre, en secondes
        "timestamp": 30.5,
        // Identifiant de média facultatif renvoyé par `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Réponse {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Nécessite la version 1.20.0 ou ultérieure de l’extension.

Renvoie les médias actuellement suivis par asbplayer, qu’ils soient `streaming` ou `local`.

### Requête {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Réponse {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Identifiant du média
            "id": "a1b2c3d4e5f6",
            // Type de média : "streaming" ou "local"
            "type": "streaming",
            // Titre d’affichage du média, s’il est disponible
            "title": "Title of the Video",
            // Favicon de l’onglet contenant le média, s’il est disponible
            "faviconUrl": "https://example.com/favicon.ico",
            // Pistes de sous-titres actuellement chargées pour ce média. Vide si aucune n’est chargée.
            "loadedSubtitles": [{
                // Numéro de piste
                "trackNumber": 0,
                // Nom de fichier de la piste de sous-titres
                "fileName": "subtitles.srt"
            }],
            // Indique si l’onglet du média est l’onglet actif de sa fenêtre
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Nécessite la version 1.24.0 ou ultérieure de l’extension.

Interroge l’historique de mining d’asbplayer.

### Requête {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Filtre facultatif à appliquer à la requête sur l’historique de mining.
        "filter": {
            // Identifiants de carte facultatifs sur lesquels filtrer. Si non spécifié (pas de clé cardIds), signifie "n’importe quel identifiant de carte".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Limite obligatoire
        "limit": 10
    }
}
```

### Réponse {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Cartes récupérées
        "cards": [
            {
                // Identifiant de la carte dans l’historique de mining d’asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Modèle de sous-titre
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Champ URL s’il est présent
                "url": "https://www.youtube.com/...",
                // Image si elle est présente
                "image": {
                    // Image encodée en Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Extension de l’image
                    "extension": "webp",
                    // Indicateur facultatif précisant que l’image est animée
                    "animated": true
                },
                // Audio s’il est présent
                "audio": {
                    // Audio encodé en Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Extension de l’audio
                    "extension": "mp3",
                    // Début du remplissage audio
                    "paddingStart": 0,
                    // Fin du remplissage audio
                    "paddingEnd": 500,
                    // Vitesse de lecture
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Nécessite la version 1.20.0 ou ultérieure de l’extension.

Renvoie les sous-titres actuellement chargés pour un média. Par défaut, la commande cible le média de l’onglet actif ; indiquez un `mediaId` renvoyé par [`get-bound-media`](#get-bound-media) pour cibler un média précis.
Renvoie une liste vide si aucun média correspondant n’est trouvé ou qu’aucun sous-titre n’est chargé.

### Requête {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // Identifiant de média facultatif renvoyé par `get-bound-media`. Par défaut, l’onglet actif si omis.
        "mediaId": "a1b2c3d4e5f6",
        // Numéros de piste facultatifs issus de `get-bound-media`. Toutes les pistes chargées sont renvoyées si omis.
        "trackNumbers": [0]
    }
}
```

### Réponse {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Sous-titres chargés. `start`/`end` sont en millisecondes ; `track` est le numéro de la piste chargée.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Nécessite l’extension version 1.24.0 ou ultérieure.

Renvoie l’état de lecture actuel d’une seule vidéo. Par défaut, la requête cible le média de l’onglet actif. Pour cibler un média précis, passez un `mediaId` renvoyé par [`get-bound-media`](#get-bound-media).
Contrairement à `get-bound-media`, l’état est lu depuis la vidéo au moment de la requête et peut donc être interrogé régulièrement.
`playbackState` est absent si aucun média correspondant n’est trouvé. Médias en streaming uniquement.

### Requête {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // Identifiant de média facultatif provenant de `get-bound-media`. Par défaut, la requête cible l’onglet actif en l’absence de cet identifiant.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Réponse {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que celui reçu dans la requête
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Absent si aucun média correspondant n’est trouvé
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Change lorsque les sous-titres sont chargés, remplacés ou effacés, ou lorsque leur minutage change.
            // Comparez uniquement pour vérifier l’égalité.
            "subtitlesRevision": 1795878000000,
            // Heure de l’horloge (millisecondes depuis l’époque Unix) à laquelle `currentTimeMs` a été lu
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Renvoie des informations sur le client asbplayer, comme les protocoles pris en charge. Les versions récentes d’asbplayer prennent en charge JSON-RPC.

### Requête {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // Identifiant de requête servant à associer la réponse au test
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Réponse {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Renvoie le document OpenRPC de la version en cours. Utilisez-le pour connaître les noms des méthodes, les paramètres, les résultats et les balises de transport actuels plutôt que de les coder en dur.

### Requête {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Réponse {#rpc-discover-response}

Renvoie le document OpenRPC qui décrit les méthodes JSON-RPC prises en charge. Consultez [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json) pour obtenir le document complet.

## Codes d’erreur {#error-codes}

Les erreurs utilisent l’objet d’erreur JSON-RPC standard :

```javascript
{
    "jsonrpc": "2.0",
    // Même id que dans la requête, ou null si l’id de la requête est inutilisable
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Détails supplémentaires facultatifs
        "data": []
    }
}
```

| Code     | Signification    | Notes                                                           |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Erreur d’analyse | La trame n’est pas un JSON valide.                              |
| `-32600` | Requête invalide | La trame n’est pas une requête JSON-RPC valide.                 |
| `-32601` | Méthode introuvable | Méthode inconnue ou indisponible sur ce transport.          |
| `-32602` | Paramètres invalides | Les paramètres de la méthode ne respectent pas le schéma. |
| `-32603` | Erreur interne   | Le gestionnaire a échoué ou a renvoyé un résultat non valide.  |
| `-32000` | Délai dépassé    | Le serveur n’a pas reçu de réponse d’asbplayer à temps.         |
| `-32001` | Aucun client     | Aucun asbplayer n’est connecté au serveur pour recevoir la requête. |
| `-32002` | Non autorisé     | Une extension externe a envoyé une commande avant son autorisation. |

Les notifications ne reçoivent jamais de réponse, même lorsque leur traitement échoue. Une requête dont l’`id` est inutilisable reçoit une réponse d’erreur avec `id: null`.

Le pont HTTP du serveur Go associe ces erreurs à des statuts HTTP ; consultez [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
