---
sidebar_position: 2
---

import project, { ankiConnectUrl, appOrigin } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import SpotlightScreenshot from '@site/src/components/SpotlightScreenshot';
import miningPlayerSpotlight from '@site/src/generated/mining-player-spotlight.json';

# Menambang takarir {#mining-subtitles}

**Menambang kalimat** adalah kegiatan membuat kartu flash dari kalimat. asbplayer membantu Anda membuat kartu kalimat berkualitas tinggi dengan menggabungkan video, audio, dan takarir ke dalam satu kartu. asbplayer terintegrasi dengan **Anki**, aplikasi kartu flash yang populer.

## Menyiapkan Anki {#setup-anki}

1. Pasang [Anki](https://apps.ankiweb.net/).
2. Tambahkan [AnkiConnect](https://ankiweb.net/shared/info/2055492159) ke Anki.
3. Jika menambang dari berkas video, tambahkan <code>{appOrigin}</code> ke `webCorsOriginList` dalam pengaturan AnkiConnect:

   <CodeBlock language="json">{JSON.stringify({
     webCorsOriginList: ['http://localhost', appOrigin],
   }, null, 2)}</CodeBlock>

   :::warning
   Pengaturan AnkiConnect menggunakan format JSON: setiap entri dalam `webCorsOriginList` kecuali entri terakhir harus diakhiri koma (`,`), dan entri terakhir tidak boleh diakhiri koma.
   :::

4. Tambahkan sebuah **Dek**.
5. Tambahkan sebuah **Jenis Catatan**.
   Sebaiknya buat jenis catatan sendiri atau gunakan yang sudah tersedia. Jika ingin langsung mulai, ikuti langkah berikut untuk membuat jenis catatan dasar:
   1. Klik Alat → Kelola Jenis Catatan.
   2. Tambahkan jenis catatan "Basic".
   3. Atur **Kolom**:
      - Kalimat
      - Kata
      - Definisi
      - Gambar
      - Audio
      - Sumber
      - URL
   4. Atur **Kartu**:
      - Depan:
        ```
        {{Sentence}}
        ```
      - Belakang:
        ```
        {{FrontSide}}
        <hr id=answer>
        {{Definition}}
        <p/>
        <div class="image">
        {{Image}}
        </div>
        <p/>
        {{Audio}}
        <p/>
        {{Source}}
        <p/>
        {{URL}}
        ```

## Mengonfigurasi asbplayer {#configure-asbplayer}

1. Buka <a href={new URL('?view=settings', project.urls.app).href}>pengaturan asbplayer</a>.
2. Atur [**URL Anki Connect**](../reference/settings.md#ankiconnect-url) agar sesuai dengan `webBindAddress` dan `webBindPort` di konfigurasi AnkiConnect (nilai bawaan <code>{ankiConnectUrl}</code>), lalu atur [**kunci API Anki Connect**](../reference/settings.md#ankiconnect-api-key) jika `apiKey` dikonfigurasi.
3. Pilih **Dek** dan **Jenis Catatan** yang baru saja Anda buat.
4. Untuk setiap kolom **Sentence**, **Definition**, **Word**, **Audio**, **Image**, **Source**, dan **URL**, pilih kolom yang sesuai pada jenis catatan.

## Memasang aplikasi kamus {#install-a-dictionary-app}

asbplayer tidak memiliki kamus bawaan. Kami menyarankan Anda memasang aplikasi kamus agar lebih mudah mengisi kolom **Definition** pada kartu. Berikut beberapa pilihan populer:

- [Yomitan](https://yomitan.wiki/) adalah ekstensi peramban yang memungkinkan Anda mencari kata dengan mengarahkan kursor ke kata tersebut. Awalnya dibuat untuk bahasa Jepang, tetapi kini mulai mendukung bahasa lain.
- [VocabSieve](https://docs.freelanguagetools.org/) adalah aplikasi belajar bahasa mandiri yang mendukung bahasa-bahasa Eropa.

## Menambang takarir {#mine-subtitles}

1. [Muat takarir](./loading-subtitles.md) ke sumber video mana pun.
2. Klik tombol **Tambang Takarir** <NoteAddIcon />.

<div style={{ marginBottom: 24 }}>
    <SpotlightScreenshot
        src="/img/generated/mining-player.png"
        alt="The asbplayer player in theater mode with a subtitle row's Mine button highlighted"
        width={640}
        spotlight={miningPlayerSpotlight}
    />
</div>
3. Isi dialog yang muncul, lalu klik **Ekspor**.

<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
    <Screenshot
        src="/img/generated/mining-dialog.png"
        alt="The Anki export dialog with the mined sentence, definition, image thumbnail, and audio"
        width={400}
    />
    <div style={{ position: 'relative', display: 'inline-block' }}>
        <Screenshot
            src="/img/generated/anki-card.png"
            alt="The resulting Anki card showing the sentence, definition, image, audio, source, and URL"
            width={400}
        />
        <img
            src="/img/anki-logo.svg"
            alt="Anki"
            height={28}
            style={{
                position: 'absolute',
                top: -10,
                left: -10,
                padding: 3,
                background: '#ffffff',
                borderRadius: 8,
                boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
            }}
        />
    </div>
</div>
