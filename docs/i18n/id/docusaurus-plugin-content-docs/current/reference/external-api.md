---
sidebar_position: 2
description: Referensi teknis antarmuka eksternal asbplayer dan server WebSocket yang mengimplementasikannya.
---

import project, { ankiConnectUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# API eksternal {#external-api}

Halaman ini merupakan referensi teknis untuk antarmuka eksternal asbplayer. Berikut cara memanggil antarmuka tersebut:

- <a href={`${project.urls.repo}/tree/main/scripts/web-socket-server`}>Server WebSocket yang disertakan</a>. Lihat [panduan](../guides/web-socket-server.md) untuk menyiapkan server WebSocket.
- (v1.23 dan yang lebih baru) Menggunakan koneksi antar-ekstensi yang diperoleh dari [browser.runtime.connect](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-connect). Lihat [panduan](../guides/external-extensions.md) untuk menghubungkan ekstensi lain ke asbplayer.

## Perintah {#commands}

asbplayer merespons perintah berikut, yang direpresentasikan sebagai pesan JSON-RPC. Skema OpenRPC tersedia [di sini](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json).

:::info
Ekstensi asbplayer v1.22 dan sebelumnya mendukung skema `{ command, messageId, body }`, bukan `{ method, id, params }`.
:::

## `mine-subtitle` {#mine-subtitle}

Secara bawaan, menambang dari tab aktif. Atur `mediaId` ke ID yang dikembalikan oleh [`get-bound-media`](#get-bound-media) untuk memilih media tertentu. Jika media tidak ditemukan atau tidak memiliki takarir, `published` bernilai `false`.

Jika `postMineAction` bernilai `2`, `noteId` memilih catatan Anki yang akan diperbarui. Jika tidak disertakan, catatan yang terakhir ditambahkan akan diperbarui. `noteId` hanya berlaku untuk media streaming dan diabaikan untuk media lokal.

Jika `forceCapture` mencantumkan `audio` atau `image`, media tersebut akan direkam ke kartu tersimpan meskipun pengaturan perekaman nonaktif. Jika perekaman gagal, kartu tetap disimpan dan kode kesalahan tercantum di `audio.error` atau `image.error` (lihat [`get-mining-history`](#get-mining-history)).

> `mediaId` dan `noteId` memerlukan ekstensi v1.20.0 atau yang lebih baru.

> `asbplayerCardId` dan `forceCapture` memerlukan ekstensi versi 1.24.0 atau lebih baru.

### Permintaan {#mine-subtitle-request}

    ```javascript
    {
        "jsonrpc": "2.0",
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "method": "mine-subtitle",
        "params": {
            // 0 = "Tidak Ada", 1 = "Tampilkan Dialog Anki", 2 = "Perbarui Kartu Terakhir", 3 = "Ekspor Kartu", 4 = "Pilih Kartu yang Akan Diperbarui"
            "postMineAction": 1,
            // Pasangan kunci-nilai yang sesuai dengan tipe catatan Anki
            "fields": {
                "key1": "value1",
                "key2": "value2"
            },
            // ID media opsional dari `get-bound-media`
            "mediaId": "a1b2c3d4e5f6",
            // ID catatan Anki opsional yang diperbarui saat postMineAction bernilai 2 (hanya media streaming)
            "noteId": 1752856898044,
            // UUID kartu opsional untuk kartu yang disimpan ke riwayat penambangan asbplayer.
            // Jika ID kartu yang ditentukan sudah ada di riwayat penambangan, kartu tersimpan akan diganti.
            "asbplayerCardId": "9cc59267-1a4d-4070-a020-3a4d0d4e508a",
            // Media yang direkam ke kartu tersimpan meskipun pengaturan perekaman nonaktif.
            "forceCapture": ["audio", "image"]
        }
    }
    ```

### Respons {#mine-subtitle-response}

    ```javascript
    {
        "jsonrpc": "2.0",
        // ID yang sama yang diterima dalam permintaan
        "id": "10281760-d787-4356-8572-f698d8ff3884",
        "result": {
            // Menunjukkan apakah perintah berhasil dipublikasikan ke klien asbplayer
            "published": true
        }
    }
    ```

## `load-subtitles` {#load-subtitles}

Secara bawaan, memuat berkas ke media di tab aktif dan menampilkan pemilih video jika tab memiliki lebih dari satu video. Atur `mediaId` ke ID yang dikembalikan oleh [`get-bound-media`](#get-bound-media) untuk memuat berkas langsung ke media tersebut.

> `mediaId` memerlukan ekstensi v1.23.0 atau yang lebih baru. Versi sebelumnya memuat berkas ke setiap tab yang memiliki video terikat.

### Permintaan {#load-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "method": "load-subtitles",
    "params": {
        "files": [{
            // Nama berkas, termasuk ekstensinya
            "name": "some-file.srt",
            // Isi berkas yang dikodekan dalam Base64
            "base64": "Zm9vYmFyY..."
        }],
        // ID media opsional dari `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Respons {#load-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan
    "id": "3565510c-342f-4cec-ad2e-dee81af88d75",
    "result": {}
}
```

## `seek-timestamp` {#seek-timestamp}

Secara bawaan, melompat ke posisi waktu pada media di tab aktif. Atur `mediaId` ke ID yang dikembalikan oleh [`get-bound-media`](#get-bound-media) untuk memilih media tertentu.

> `mediaId` memerlukan ekstensi v1.20.0 atau yang lebih baru. Melompat pada media lokal memerlukan ekstensi v1.23.0 atau yang lebih baru.

### Permintaan {#seek-timestamp-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "method": "seek-timestamp",
    "params": {
        //Waktu tujuan lompatan dalam detik
        "timestamp": 30.5,
        // ID media opsional dari `get-bound-media`
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Respons {#seek-timestamp-response}

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan
    "id": "6e4b2d8f-3a1c-4d9e-8f7b-2c0a9d5e1f3b",
    "result": {}
}
```

## `get-bound-media` {#get-bound-media}

> Memerlukan ekstensi v1.20.0 atau yang lebih baru.

Mengembalikan media yang sedang dilacak asbplayer, termasuk media `streaming` dan `local`.

### Permintaan {#get-bound-media-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-bound-media",
    "params": {}
}
```

### Respons {#get-bound-media-response}

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        "media": [{
            // Pengenal media
            "id": "a1b2c3d4e5f6",
            // Jenis media: "streaming" atau "local"
            "type": "streaming",
            // Judul tampilan media, jika tersedia
            "title": "Title of the Video",
            // Favicon tab yang berisi media, jika tersedia
            "faviconUrl": "https://example.com/favicon.ico",
            // Trek takarir yang sedang dimuat untuk media ini. Kosong jika tidak ada yang dimuat.
            "loadedSubtitles": [{
                // Nomor trek
                "trackNumber": 0,
                // Nama berkas trek takarir
                "fileName": "subtitles.srt"
            }],
            // Menunjukkan apakah tab media adalah tab aktif di jendelanya
            "active": true
        }]
    }
}
```

## `get-mining-history` {#get-mining-history}

> Memerlukan ekstensi versi 1.24.0 atau lebih baru.

Meminta riwayat penambangan asbplayer.

### Permintaan {#get-mining-history-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "method": "get-mining-history",
    "params": {
        // Filter opsional untuk diterapkan pada kueri riwayat penambangan.
        "filter": {
            // ID kartu opsional untuk penyaringan. Jika tidak ditentukan (tanpa kunci cardIds), berarti "ID kartu apa pun".
            "cardIds": ["0d4016ef-0b86-4259-a9bd-bd881ca55144", "ad6f113c-f84b-4f32-a3a8-c75bfcbcceaf"]
        },
        // Batas wajib
        "limit": 10
    }
}
```

### Respons {#get-mining-history-response}

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan
    "id": "9f1c2b3a-4d5e-6f70-8190-a1b2c3d4e5f6",
    "result": {
        // Kartu yang diambil
        "cards": [
            {
                // ID kartu di riwayat penambangan asbplayer
                "id": "18347f58-9be0-49ef-8177-97e957754f4e",
                // Model takarir
                "subtitle": {
                    "start": 1920,
                    "end": 4390,
                    "text": "LLMについてよく耳にする否定的な意見としては...",
                    "track": 0
                },
                // Kolom URL jika ada
                "url": "https://www.youtube.com/...",
                // Gambar jika ada
                "image": {
                    // Gambar yang dikodekan dalam Base64
                    "base64": "UklGRlYfCQBXRUJQVlA4WAoAAAACAAAA1QYA1wM...",
                    // Ekstensi gambar
                    "extension": "webp",
                    // Penanda opsional bahwa gambar bersifat animasi
                    "animated": true
                },
                // Audio jika ada
                "audio": {
                    // Audio yang dikodekan dalam Base64
                    "base64": "//u0BAAP8AAAaQAAAAgAAA0g...",
                    // Ekstensi audio
                    "extension": "mp3",
                    // Awal padding audio
                    "paddingStart": 0,
                    // Akhir padding audio
                    "paddingEnd": 500,
                    // Kecepatan pemutaran
                    "playbackRate": 1
                }
            }
        ]
    }
}
```

## `get-subtitles` {#get-subtitles}

> Requires extension v1.20.0+

Mengembalikan takarir yang sedang dimuat untuk suatu media. Secara bawaan, perintah ini memilih media di tab aktif; berikan `mediaId` dari [`get-bound-media`](#get-bound-media) untuk memilih media tertentu.
Mengembalikan daftar kosong jika media yang cocok tidak ditemukan atau tidak ada takarir yang dimuat.

### Permintaan {#get-subtitles-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "method": "get-subtitles",
    "params": {
        // ID media opsional dari `get-bound-media`. Jika dihilangkan, menggunakan tab aktif.
        "mediaId": "a1b2c3d4e5f6",
        // Nomor trek opsional dari `get-bound-media`. Jika dihilangkan, semua trek yang dimuat akan dikembalikan.
        "trackNumbers": [0]
    }
}
```

### Respons {#get-subtitles-response}

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan
    "id": "2d7e8a1b-9c4f-4e3a-8b6d-1f0c5a2e9d7b",
    "result": {
        // Takarir yang dimuat. `start`/`end` dalam milidetik; `track` adalah nomor trek yang dimuat.
        "subtitles": [
            { "text": "Hello", "start": 1000, "end": 2000, "track": 0 }
        ]
    }
}
```

## `get-playback-state` {#get-playback-state}

> Memerlukan ekstensi versi 1.25.0 atau yang lebih baru.

Mengembalikan status pemutaran saat ini dari satu video. Secara default, media di tab aktif yang menjadi sasaran. Untuk memilih media tertentu, berikan `mediaId` yang dikembalikan oleh [`get-bound-media`](#get-bound-media).
Berbeda dengan `get-bound-media`, status dibaca dari video saat permintaan dibuat, sehingga dapat diperiksa secara berkala.
`playbackState` tidak ada jika media yang cocok tidak ditemukan. Hanya untuk media streaming.

### Permintaan {#get-playback-state-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "method": "get-playback-state",
    "params": {
        // ID media opsional dari `get-bound-media`. Jika dihilangkan, sasarannya adalah tab aktif.
        "mediaId": "a1b2c3d4e5f6"
    }
}
```

### Respons {#get-playback-state-response}

```javascript
{
    "jsonrpc": "2.0",
    // id yang sama dengan yang diterima dalam permintaan
    "id": "5f1b9c2e-7a3d-4e8f-9b1a-2c6d0e4f8a13",
    "result": {
        // Tidak ada jika media yang cocok tidak ditemukan
        "playbackState": {
            "currentTimeMs": 61234,
            "paused": false,
            "playbackRate": 1,
            // Berubah saat subtitle dimuat, diganti, atau dihapus, atau saat waktunya berubah.
            // Bandingkan hanya untuk memeriksa apakah nilainya sama.
            "subtitlesRevision": 1795878000000,
            // Waktu jam (milidetik sejak epoch Unix) saat `currentTimeMs` dibaca
            "sampledAt": 1795878123456
        }
    }
}
```

## `client-info` {#client-info}

Mengembalikan informasi klien asbplayer, seperti protokol yang didukung. Versi asbplayer terbaru mendukung JSON-RPC.

### Permintaan {#client-info-request}

```javascript
{
    "jsonrpc": "2.0",
    // ID permintaan yang digunakan untuk mengorelasikan respons pemeriksaan
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "method": "client-info",
    "params": {}
}
```

### Respons {#client-info-response}

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan
    "id": "e3b0c442-98fc-4c14-9b2c-1c5a2e9d7b6f",
    "result": {
        "protocols": ["jsonrpc-2.0"]
    }
}
```

## `rpc.discover` {#rpc-discover}

Mengembalikan dokumen OpenRPC untuk build yang sedang berjalan. Gunakan dokumen ini untuk mengetahui nama metode, parameter, hasil, dan tag transport saat ini alih-alih menuliskannya secara tetap.

### Permintaan {#rpc-discover-request}

```javascript
{
    "jsonrpc": "2.0",
    "id": "5f2b9c4d-7e1a-4b8f-9d3c-6a0e2f7b1c84",
    "method": "rpc.discover",
    "params": {}
}
```

### Respons {#rpc-discover-response}

Mengembalikan dokumen OpenRPC yang menjelaskan metode JSON-RPC yang didukung. Lihat [`external-api/openrpc.json`](https://github.com/asbplayer/asbplayer/blob/main/external-api/openrpc.json) untuk dokumen lengkapnya.

## Kode kesalahan {#error-codes}

Kesalahan menggunakan objek kesalahan JSON-RPC standar:

```javascript
{
    "jsonrpc": "2.0",
    // ID yang sama yang diterima dalam permintaan, atau null jika ID permintaan tidak dapat digunakan
    "id": "10281760-d787-4356-8572-f698d8ff3884",
    "error": {
        "code": -32602,
        "message": "Invalid params",
        // Detail tambahan opsional
        "data": []
    }
}
```

| Kode     | Arti             | Catatan                                                         |
| -------- | ---------------- | --------------------------------------------------------------- |
| `-32700` | Kesalahan parse  | Frame bukan JSON yang valid.                                     |
| `-32600` | Permintaan tidak valid | Frame bukan permintaan JSON-RPC yang valid.                |
| `-32601` | Metode tidak ditemukan | Metode tidak dikenal atau tidak tersedia pada transport tersebut. |
| `-32602` | Parameter tidak valid | Parameter metode gagal divalidasi terhadap skema.          |
| `-32603` | Kesalahan internal | Penangan gagal atau mengembalikan hasil yang gagal divalidasi. |
| `-32000` | Waktu permintaan habis | Server tidak menerima respons dari asbplayer tepat waktu. |
| `-32001` | Tidak ada klien | Tidak ada asbplayer yang terhubung untuk menerima penerusan permintaan dari server. |
| `-32002` | Belum disetujui | Ekstensi eksternal mengirim perintah sebelum disetujui.       |

Notifikasi tidak pernah dijawab, termasuk saat penanganannya gagal. Permintaan dengan `id` yang tidak dapat digunakan menerima respons kesalahan dengan `id: null`.

Bridge HTTP pada server Go memetakan kesalahan ini ke status HTTP; lihat [`external-api/README.md`](https://github.com/asbplayer/asbplayer/blob/main/external-api/README.md#error-codes).
