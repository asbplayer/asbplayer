---
sidebar_position: 2
description: Tekninen viite asbplayerin ulkoiseen käyttöliittymään ja sitä toteuttavaan WebSocket-palvelimeen.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# Ulkoinen API {#external-api}

Tämä sivu on asbplayerin ulkoisen käyttöliittymän tekninen viite. Käyttöliittymää voi kutsua seuraavilla tavoilla:

- <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>valmiiksi pakattu WebSocket-palvelin</a>. Katso [oppaasta](../guides/web-socket-server.md), miten WebSocket-palvelin määritetään.
- (v1.23 ja uudemmat) Laajennusten välinen yhteys, joka saadaan [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect)-kutsulla. Katso [oppaasta](../guides/external-extensions.md), miten asbplayeriin yhdistetään toisesta laajennuksesta.

## Komennot {#commands}

asbplayer vastaa seuraaviin JSON-RPC-viesteinä esitettyihin komentoihin. OpenRPC-skeema löytyy [täältä](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
asbplayerin laajennusversiot 1.22 ja sitä vanhemmat tukevat skeemaa `{ command, messageId, body }` skeeman `{ method, id, params }` sijaan.
:::

## `mine-subtitle` {#mine-subtitle}

Oletuksena kortti louhitaan aktiivisesta välilehdestä. Kohdista toiminto tiettyyn mediaan asettamalla `mediaId` arvoksi tunnus, jonka [`get-bound-media`](#get-bound-media) palauttaa. Jos mediaa ei löydy tai siinä ei ole tekstityksiä, `published` on `false`.

Kun `postMineAction` on `2`, `noteId` määrittää päivitettävän Anki-muistiinpanon. Jos arvoa ei anneta, päivitetään viimeksi lisätty muistiinpano. `noteId` koskee vain suoratoistomediaa, ja paikallisessa mediassa se ohitetaan.

Kun `forceCapture` sisältää arvon `audio` tai `image`, kyseinen media tallennetaan kortille, vaikka tallennusasetukset olisivat pois käytöstä. Myös epäonnistunut tallennus jättää kortin talteen, ja virhekoodi näkyy kentässä `audio.error` tai `image.error` (katso [`get-mining-history`](#get-mining-history)).

> `mediaId` ja `noteId` vaativat laajennuksen version 1.20.0 tai uudemman.

> `asbplayerCardId` ja `forceCapture` edellyttävät laajennuksen versiota 1.24.0 tai uudempaa.

### Pyyntö {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Tyhjä", 1 = "Näytä Anki-valintaikkuna", 2 = "Päivitä edellinen kortti", 3 = "Vie kortti", 4 = "Valitse päivitettävät kortit"
            "postMineAction": 1,
            // Anki-muistiinpanotyypin mukaiset avain-arvo-parit
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // Valinnainen median tunnus komennosta `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // Valinnainen päivitettävän Anki-muistiinpanon tunnus, kun postMineAction on 2 (vain suoratoistomedia)
            "noteId": 1752856898044,
            // Valinnainen kortin UUID, joka tallennetaan asbplayerin louhintahistoriaan.
            // Jos annettu kortin tunnus on jo louhintahistoriassa, tallennettu kortti korvataan.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Kortille tallennettava media, vaikka tallennusasetukset olisivat pois käytöstä.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Vastaus {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // Sama tunnus kuin pyynnössä
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Julkaistiinko komento onnistuneesti asbplayer-asiakkaalle
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Oletuksena tiedostot ladataan aktiivisen välilehden mediaan. Jos välilehdellä on useita videoita, näytetään videon valitsin. Lataa tiedostot suoraan tiettyyn mediaan asettamalla `mediaId` arvoksi tunnus, jonka [`get-bound-media`](#get-bound-media) palauttaa.

> `mediaId` vaatii laajennuksen version 1.23.0 tai uudemman. Aiemmat versiot lataavat tiedostot jokaiseen välilehteen, johon on yhdistetty video.

### Pyyntö {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Tiedoston nimi tiedostopäätteineen
            "name": "some-file.srt",
            // Tiedoston sisältö Base64-koodattuna
            "base64": "Zm9vYmFyY..."
        }],
        // Valinnainen median tunnus komennosta `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Vastaus {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Oletuksena komento siirtää aktiivisen välilehden median toistokohtaa. Kohdista toiminto tiettyyn mediaan asettamalla `mediaId` arvoksi tunnus, jonka [`get-bound-media`](#get-bound-media) palauttaa.

> `mediaId` vaatii laajennuksen version 1.20.0 tai uudemman. Paikallisessa mediassa siirtyminen vaatii laajennuksen version 1.23.0 tai uudemman.

### Pyyntö {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //Siirtymäaika sekunteina
        "timestamp": 30.5,
        // Valinnainen median tunnus komennosta `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Vastaus {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Vaatii laajennuksen version 1.20.0 tai uudemman.

Palauttaa median, jota asbplayer parhaillaan seuraa, mukaan lukien sekä `streaming`- että `local`-median.

### Pyyntö {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Vastaus {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Median tunnus
            "id": "a1b2c3d4e5f6",
            // Median tyyppi: "streaming" tai "local"
            "type": "streaming",
            // Median näytettävä otsikko, jos saatavilla
            "title": "Title of the Video",
            // Median sisältävän välilehden favicon, jos saatavilla
            "faviconUrl": "https://example.com/favicon.ico",
            // Medialle parhaillaan ladatut tekstitysraidat. Tyhjä, jos niitä ei ole ladattu.
            "loadedSubtitles": [{
                // Raidan numero
                "trackNumber": 0,
                // Tekstitysraidan tiedostonimi
                "fileName": "subtitles.srt"
            }],
            // Onko median välilehti oman ikkunansa aktiivinen välilehti
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Edellyttää laajennuksen versiota 1.24.0 tai uudempaa.

Hakee asbplayerin louhintahistorian.

### Pyyntö {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Valinnainen louhintahistorian kyselyyn lisättävä suodatin.
        "filter": {
            // Valinnaiset korttitunnukset suodatusta varten. Jos niitä ei anneta (ei cardIds-avainta), tarkoittaa "mitä tahansa korttitunnusta".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Pakollinen raja
        "limit": 10
    }
}
```

### Vastaus {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Haetut kortit
        "cards": [
            {
                // Kortin tunnus asbplayerin louhintahistoriassa
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Tekstitysmalli
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // URL-kenttä, jos sellainen on
                "url": "https://www.youtube.com/...",
                // Kuva, jos sellainen on
                "image": {
                    // Kuva Base64-koodattuna
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Kuvan tiedostopääte
                    "extension": "webp",
                    // Valinnainen lippu, joka osoittaa, onko kuva animoitu
                    "animated": true
                },
                // Ääni, jos sellainen on
                "audio": {
                    // Ääni Base64-koodattuna
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Äänen tiedostopääte
                    "extension": "mp3",
                    // Äänen alun täyte
                    "paddingStart": 0,
                    // Äänen lopun täyte
                    "paddingEnd": 500,
                    // Toistonopeus
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Vaatii laajennuksen version 1.20.0 tai uudemman.

Palauttaa mediaan parhaillaan ladatut tekstitykset. Oletuksena kohteena on aktiivisen välilehden media; kohdista tiettyyn mediaan välittämällä sen `mediaId`, jonka saat komennosta [`get-bound-media`](#get-bound-media).
Palauttaa tyhjän luettelon, jos vastaavaa mediaa ei löydy tai tekstityksiä ei ole ladattu.

### Pyyntö {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // Valinnainen median tunnus komennosta `get-bound-media`. Oletuksena aktiivinen välilehti, jos se jätetään pois.
        "mediaId": "a1b2c3d4e5f6",
        // Valinnaiset raitanumerot komennosta `get-bound-media`. Jos ne jätetään pois, palautetaan kaikki ladatut raidat.
        "trackNumbers": [0]
    }
}
```

### Vastaus {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Ladatut tekstitykset. `start`/`end` ovat millisekunteina; `track` on ladatun raidan numero.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Vaatii laajennuksen version 1.24.0 tai uudemman.

Palauttaa yhden videon nykyisen toistotilan. Oletusarvoisesti kohteena on aktiivisen välilehden media. Voit valita tietyn median välittämällä [`get-bound-media`](#get-bound-media)-kutsusta saadun `mediaId`-tunnisteen.
Toisin kuin `get-bound-media`-kutsussa, tila luetaan videosta pyyntöhetkellä, joten sitä voi kysellä toistuvasti.
`playbackState` puuttuu, jos vastaavaa mediaa ei löydy. Vain suoratoistomedialle.

### Pyyntö {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // Valinnainen median tunniste `get-bound-media`-kutsusta. Jos se jätetään pois, kohteena on aktiivinen välilehti.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Vastaus {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama id kuin pyynnössä
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Puuttuu, jos vastaavaa mediaa ei löydy
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Muuttuu, kun tekstitykset ladataan, korvataan tai tyhjennetään tai niiden ajoitus muuttuu.
            // Vertaa vain yhtäsuuruuden tarkistamiseksi.
            "subtitlesRevision": 1795878000000,
            // Kellonaika (millisekunteina Unix-epookista), jolloin `currentTimeMs` luettiin
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Palauttaa asbplayer-asiakkaan tiedot, kuten tuetut protokollat. asbplayerin uusimmat versiot tukevat JSON-RPC:tä.

### Pyyntö {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // Pyynnön tunnus koetinvastauksen yhdistämiseen
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Vastaus {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Palauttaa käytössä olevan koontiversion OpenRPC-dokumentin. Käytä sitä nykyisten metodien nimien, parametrien, tulosten ja siirtotunnisteiden selvittämiseen niiden kovakoodauksen sijaan.

### Pyyntö {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Vastaus {#rpc-discover-response}

Palauttaa tuettuja JSON-RPC-metodeja kuvaavan OpenRPC-dokumentin. Katso koko dokumentti tiedostosta [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

## Virhekoodit {#error-codes}

Virheissä käytetään JSON-RPC:n vakiomuotoista virheobjektia:

```javascript
{
    "jsonrpc": "2.0",
    // Sama tunnus kuin pyynnössä, tai null, jos pyynnön tunnus ei ole käyttökelpoinen
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Valinnaiset lisätiedot
        "data": []
    }
}
```

| Koodi    | Merkitys         | Huomautukset                                                    |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Jäsennysvirhe     | Kehys ei ole kelvollista JSON-muotoa.                           |
| `-32600` | Virheellinen pyyntö | Kehys ei ole kelvollinen JSON-RPC-pyyntö.                    |
| `-32601` | Metodia ei löydy | Tuntematon metodi tai metodia ei ole saatavilla kyseisellä siirtotavalla. |
| `-32602` | Virheelliset parametrit | Metodin parametrit eivät läpäisseet skeeman validointia. |
| `-32603` | Sisäinen virhe   | Käsittelijä epäonnistui tai palautti tuloksen, joka ei läpäissyt validointia. |
| `-32000` | Pyynnön aikakatkaisu | Palvelin ei saanut vastausta asbplayerilta ajoissa.          |
| `-32001` | Ei asiakkaita    | Palvelimeen ei ole yhdistetty asbplayeria, jolle pyyntö voitaisiin välittää. |
| `-32002` | Ei hyväksytty    | Ulkoinen laajennus lähetti komennon ennen hyväksyntää.          |

Ilmoituksiin ei koskaan vastata, vaikka niiden käsittely epäonnistuisi. Pyyntö, jonka `id` ei ole käyttökelpoinen, saa virhevastauksen, jossa `id: null`.

Go-palvelimen HTTP-silta muuntaa nämä virheet HTTP-tilakoodeiksi. Katso [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
