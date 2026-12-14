---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android & iOS {#mobile}

Meskipun pengalaman pengguna lebih terbatas daripada di desktop, asbplayer dapat digunakan di perangkat Android dan iOS.

## Situs web {#website}

<a href={project.urls.app}>Situs web</a> dapat digunakan di Android maupun iOS. Di perangkat seluler, **UI overlay** ditampilkan di bagian atas video saat dijeda, disertai gestur sentuh untuk mengontrol pemutaran dan pencarian.

Situs web juga dapat dipasang ke layar utama sebagai aplikasi web progresif untuk penggunaan offline. Lihat [Pasang sebagai Aplikasi (Offline)](./install-as-app.md#add-to-home-screen) untuk menyiapkan PWA.

:::note
Safari iOS tidak mendukung handel file lokal yang persisten (File System Access API), sehingga **Pulihkan sesi terakhir** tidak dapat membuka ulang file video lokal secara otomatis setelah aplikasi ditutup. Pilih kembali file video dari aplikasi File saat memulai sesi baru.
:::

### Kontrol media dan pemutaran latar belakang {#media-controls}

Video muncul di kontrol media perangkat, seperti layar kunci, Pusat Kontrol di iOS, atau notifikasi media di Android, dengan judul dan bingkai dari video. Dari sana Anda dapat memutar, menjeda, menggeser, serta mencari ke belakang atau ke depan sesuai [interval pencarian](../reference/settings.md#seek-interval-seconds) yang dikonfigurasi. Pemutaran berlanjut saat Anda beralih ke aplikasi lain atau mengunci layar.

:::note
Di iOS, pemutaran dari kontrol media saat aplikasi berada di latar belakang tidak berfungsi setelah video dijeda lebih dari beberapa detik, baik Anda menjedanya di aplikasi maupun dari kontrol media. Kontrol media menampilkan video sedang diputar, tetapi tidak ada suara dan video tidak maju. Buka aplikasi, lalu jeda dan putar untuk melanjutkan. Ini adalah [bug WebKit](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Gambar dalam gambar {#picture-in-picture}

Jika browser mendukungnya, kontrol di bagian bawah menampilkan tombol **PiP** yang memindahkan video ke jendela mengambang, sehingga Anda dapat terus menonton sambil menggunakan aplikasi lain.

### Gestur video {#video-gestures}

- **Ketuk sekali** video (atau area letterbox) untuk beralih antara memutar dan menjeda.
- **Ketuk dua kali di kiri atau kanan** (35% bagian luar layar) untuk mencari mundur atau maju sesuai [interval pencarian](../reference/settings.md#seek-interval-seconds) yang dikonfigurasi tanpa menjeda pemutaran. Ketukan cepat tambahan di sisi yang sama akan terus menambahkan jarak pencarian.
- **Usap ke kiri atau kanan** untuk menuju awal subtitle sebelumnya (usap ke kiri) atau berikutnya (usap ke kanan).
- **Ketuk subtitle atau kata** untuk menampilkan anotasi saat diarahkan (seperti cara baca yang hanya muncul saat diarahkan, popup glos, sorotan, atau subtitle buram). Ketuk kata lain untuk beralih, atau ketuk lagi maupun di luar subtitle untuk menutupnya.
- **Seret timeline** di kontrol bawah untuk mencari sambil melihat pratinjau timestamp secara langsung (pencarian dilakukan saat dilepas).
- **Seret atau ubah ukuran masker blur** dengan sentuhan saat blur hardsub diaktifkan.

### Overlay seluler {#mobile-overlay}

Pill overlay seluler muncul di bagian atas video setiap kali pemutaran dijeda (atau saat merekam).

- **Usap ke atas atau ke bawah** pada pembacaan tengah untuk beralih di antara tiga mode:
    1. **Timestamp saat ini** (`0:00`)
    2. **Offset subtitle** (`±0.00`)
    3. **Kecepatan pemutaran** (`×1.00`)
- **Ketuk pembacaan offset atau kecepatan pemutaran** untuk mengetik nilai yang tepat.
- **Ketuk `<` atau `>`** di samping pembacaan:
    - Dalam mode **timestamp**, menuju subtitle sebelumnya atau berikutnya (atau bergerak sesuai [interval pencarian](../reference/settings.md#seek-interval-seconds) jika belum ada subtitle yang dimuat).
    - Dalam mode **offset subtitle**, ubah offset agar subtitle sebelumnya atau berikutnya sejajar dengan timestamp saat ini.
    - Dalam mode **kecepatan pemutaran**, kurangi atau tambah kecepatan sesuai [langkah penyesuaian kecepatan pemutaran](../reference/settings.md#playback-speed-adjust-step) yang dikonfigurasi.
- **Tekan dan tahan `<` atau `>`** untuk terus menyesuaikan offset subtitle sebesar ±100 ms (dalam mode offset) atau kecepatan pemutaran sesuai [langkah penyesuaian kecepatan pemutaran](../reference/settings.md#playback-speed-adjust-step) (dalam mode kecepatan).
- **Tombol tindakan** pada pill:
    - **Tambang / Rekam**: ketuk untuk menambang subtitle saat ini (atau memulai/menghentikan perekaman manual saat tidak ada subtitle yang dimuat atau saat perekaman berlangsung). **Tekan dan tahan** untuk membuka menu tangkapan: **Mulai Merekam** meski subtitle sudah dimuat, **Salin** subtitle saat ini, atau gunakan **Tangkapan layar** untuk mengganti screenshot kartu terakhir yang ditambang dengan bingkai saat ini.
    - **Subtitle**: ketuk untuk mengaktifkan atau menonaktifkan semua subtitle. Jika beberapa trek subtitle dimuat, **tekan dan tahan** untuk mengaktifkan atau menonaktifkan trek subtitle video satu per satu.
    - **Mode pemutaran & resep**: ketuk untuk beralih di antara mode pemutaran dan resep.
    - **Status kata** (muncul setelah mengetuk kata pada trek dengan [**Aktifkan pengumpulan kata dari takarir**](../reference/settings.md#enable-word-collection-from-subtitles) diaktifkan): ketuk ikon tag untuk menetapkan status kata atau mengaktifkan/menonaktifkan **Diabaikan**.

### Daftar subtitle {#subtitle-list}

Dalam orientasi potret, daftar subtitle berada di bawah video; dalam orientasi lanskap, daftar berada di samping video. Dalam kedua orientasi, daftar dapat ditampilkan atau disembunyikan dari kontrol video.

- **Ketuk subtitle** untuk menuju ke sana. Mengetuk kata akan menampilkan anotasi saat diarahkan. Dengan [**Aktifkan pengumpulan kata dari takarir**](../reference/settings.md#enable-word-collection-from-subtitles) diaktifkan, tombol tag juga muncul di sudut untuk menetapkan status atau mengaktifkan/menonaktifkan **Diabaikan**. Tekan lama dengan satu jari tetap menggunakan pemilihan teks asli (untuk Menyalin atau Mencari).
- **Tahan dua jari** pada baris subtitle untuk masuk ke mode pilih beberapa, lalu **ketuk baris lain** untuk memilih atau membatalkannya sambil menggulir seperti biasa dengan satu jari. Ketuk **Tambang** di bilah atas untuk menambang rentang terpilih sekaligus, atau **Batal** (atau batalkan pilihan baris terakhir) untuk keluar.
- **Seret dengan tiga jari** di mana saja pada daftar subtitle (atau seret tepinya) untuk mengubah ukuran (ke atas atau bawah dalam potret, ke kiri atau kanan dalam lanskap). Dalam potret, daftar akan menyesuaikan ke tinggi sesuai rasio aspek video, tetapi masih dapat disesuaikan ke kedua arah; dalam lanskap, daftar berhenti mengecil setelah video sejajar dengan layar.
- **Tahan tiga jari** pada daftar subtitle untuk membuka bilah pencarian **Temukan** (padanan sentuh `Ctrl+F` / `Cmd+F`).

## Menghubungkan ke AnkiConnect dan Yomitan di PC {#connecting-to-pc}

Di Android, [AnkiConnect Android](#anki-integration) dapat dijalankan langsung di perangkat. Jika cara tersebut tidak berfungsi, Anda lebih suka menambang ke Anki desktop, menggunakan iOS, atau membutuhkan dukungan [anotasi](./annotation.md) melalui [yomitan-api](https://github.com/yomidevs/yomitan-api), hubungkan asbplayer seluler ke AnkiConnect dan `yomitan-api` yang berjalan di PC.

Cara termudah dan paling andal adalah menggunakan [Tailscale](https://tailscale.com/). Layanan ini gratis untuk penggunaan pribadi, bekerja konsisten di rumah maupun dari jarak jauh, menyediakan HTTPS secara otomatis, dan jauh lebih aman daripada mengekspos port lokal secara langsung.

1. Pasang dan masuk ke [Tailscale](https://tailscale.com/) di PC dan perangkat seluler, lalu aktifkan sertifikat HTTPS di konsol admin Tailscale.
2. Di PC, ekspos AnkiConnect (`8765`) dan, secara opsional, `yomitan-api` (`19633`) melalui HTTPS di tailnet Anda:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (untuk anotasi)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Di perangkat seluler (dengan Tailscale terhubung), buka pengaturan asbplayer dan atur [**URL AnkiConnect**](../reference/settings.md#ankiconnect-url) serta [**URL API Yomitan**](../reference/settings.md#yomitan-api-url) ke URL `https://<machine>.<tailnet>.ts.net:8765` dan `:19633` yang ditampilkan oleh `tailscale serve`.
4. Atur Tailscale di PC agar berjalan dalam mode tanpa pengawasan sehingga layanan tetap berjalan otomatis saat startup. **Anki** harus tetap terbuka agar AnkiConnect berfungsi dan **browser desktop** harus berjalan agar `yomitan-api` berfungsi.

:::note
Menghubungkan secara langsung tanpa alat seperti Tailscale (misalnya melalui IP LAN lokal) membutuhkan penyiapan tambahan, tidak berfungsi dari jarak jauh tanpa penerusan port, dan mungkin diblokir oleh aturan konten campuran browser karena situs asbplayer menggunakan HTTPS.
:::

## Android {#android}

Ekstensi browser dan AnkiConnect Android ditujukan khusus untuk perangkat Android.

### Ekstensi {#extension}

:::warning
**Banyak fitur tidak tersedia**: **panel samping**, **screenshot**, dan **antarmuka WebSocket**. Lihat tabel di bagian [kompatibilitas](../compatibility.md#browsers-and-features) untuk mengetahui fitur yang didukung dan tidak didukung di setiap browser.
:::

Sama seperti di situs web, cara utama berinteraksi dengan ekstensi asbplayer adalah melalui **UI overlay**. Panel samping tidak tersedia, jadi **subtitle dimuat dengan memilih tombol asbplayer dari menu ekstensi browser**. Keyboard (Bluetooth) tidak wajib, tetapi dapat berguna jika Anda lebih suka menggunakan [pintasan keyboard](../reference/settings.md#keyboard-shortcuts) dengan ekstensi.

Berikut browser Android tempat asbplayer dapat dipasang.

#### Firefox untuk Android {#firefox-for-android}

Pasang asbplayer dari <a href={project.extension.firefoxAndroid.storeUrl}>halaman AMO</a>. Firefox untuk Android memiliki batasan yang sama dengan Firefox: audio dari streaming yang dilindungi DRM tidak dapat direkam.

#### Edge Canary {#edge-canary}

Edge Canary adalah browser seluler berbasis Chromium lainnya yang dapat menjalankan ekstensi. Saat panduan ini ditulis, asbplayer di Edge Canary belum mendukung perekaman audio.
Untuk memasang asbplayer di Edge Canary:

1. Unduh file `crx` asbplayer dari <a href={`${project.urls.repo}/releases/latest`}>halaman rilis</a>.
2. Jika belum diaktifkan, nyalakan mode developer di pengaturan Edge Canary dengan membuka "Tentang Microsoft Edge" dan mengetuk string versi build beberapa kali.
3. Dari **Opsi Developer**, ketuk **Instal ekstensi melalui crx** dan pilih file `crx` yang baru diunduh.

#### Kiwi Browser (dihentikan) {#kiwi-browser-discontinued}

Kiwi Browser adalah browser seluler berbasis Chromium yang dapat menjalankan ekstensi. Namun, pengembangannya telah dihentikan dan satu-satunya cara untuk memasangnya adalah dari [halaman GitHub](https://github.com/kiwibrowser/src.next/releases). Setelah Kiwi Browser terpasang, asbplayer dapat dipasang dari <a href={project.extension.chrome.storeUrl}>web store</a> Chrome.

### Integrasi Anki {#anki-integration}

Pasang [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) untuk integrasi Anki lokal di perangkat, atau lihat [Menghubungkan ke AnkiConnect dan Yomitan di PC](#connecting-to-pc) jika Anda lebih memilih terhubung ke Anki desktop.
