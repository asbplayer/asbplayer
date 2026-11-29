---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Waktu takarir {#subtitle-timing}

Berkas takarir sering kali tidak selaras dengan sumber video tempat berkas itu dimuat. Untuk mengatasinya, asbplayer menyediakan cara untuk menyesuaikan waktu takarir secara manual.

## Pintasan keyboard {#keyboard-shortcuts}

Cara tercepat untuk memperbaiki waktu takarir adalah menggunakan [pintasan keyboard offset takarir](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Ada dua rangkaian pintasan untuk menyesuaikan offset takarir:

- `Ctrl + Left/Right` atau `Shift + Left/Right`: Selaraskan penanda waktu saat ini dengan takarir di kiri atau kanan.
- `Ctrl + Shift + Left/Right`: Geser penanda waktu saat ini `100ms` ke kiri atau kanan.

Biasanya, langkah untuk menemukan offset yang tepat seperti berikut:

1. Tunggu hingga karakter mulai berbicara.
2. Tekan `Ctrl + Left/Right` sampai takarir yang sesuai dengan dialog karakter muncul di layar.
3. Tekan `Ctrl + Shift + Right/Left` sampai waktu takarir tepat sesuai dengan dialog.

## Antarmuka Overlay {#overlay-ui}

Antarmuka Overlay menyediakan tombol yang menjalankan fungsi yang sama dengan pintasan keyboard di atas.

1. Gulir bagian paling kanan ke kontrol **tengah**.
2. Klik tombol kiri atau kanan untuk menyelaraskan takarir kiri atau kanan dengan penanda waktu saat ini.
3. Klik dan **tahan** tombol kiri atau kanan untuk menggeser penanda waktu saat ini `100ms` ke kiri atau kanan.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
