---
sidebar_position: 1
---

import project from '@site/src/project';

# Apa itu asbplayer? {#what-is-asbplayer}

## Asisten belajar bahasa {#a-language-learning-assistant}

**asbplayer** adalah asisten belajar bahasa yang memudahkan Anda belajar melalui video bertakarir. Pembuat pertamanya membuat asbplayer untuk membantu dirinya belajar bahasa Jepang dengan [AJATT](https://tatsumoto-ren.github.io/blog/whats-ajatt.html). Aplikasi ini kemudian populer di komunitas belajar bahasa Jepang [Refold](https://refold.la/) sebagai alat untuk **menambang kalimat** dan **mengelola takarir**. Fitur asbplayer terus berkembang. Dengan asbplayer, Anda dapat:

- **Membuat kartu flash multimedia berkualitas tinggi dengan mudah** dari video bertakarir.
- **Memuat takarir yang teksnya dapat dipilih ke sebagian besar sumber video**, termasuk sumber streaming. Anda dapat menggunakan **takarir yang terdeteksi otomatis** di layanan streaming populer seperti Netflix dan YouTube, atau **berkas takarir** sendiri. Algoritma deteksi takarir umum sebagai cadangan memungkinkan asbplayer mendeteksi takarir di 85% layanan streaming lainnya.
- **Menjelajahi takarir** menggunakan **daftar takarir yang dapat dinavigasi**.
- **Menggunakan [pintasan keyboard](./reference/settings.md#keyboard-shortcuts) yang dapat disesuaikan** untuk mengakses sebagian besar fitur asbplayer.
- **Mengoptimalkan pembelajaran bahasa** dengan **mode pemutaran** seperti:
    - **Pemutaran ringkas**: Lewati bagian video tanpa takarir.
    - **Pemutaran maju cepat**: Majukan video dengan cepat melewati bagian tanpa takarir.
    - **Jeda otomatis**: Jeda otomatis di awal atau akhir setiap takarir.
    - **Ulangi**: Ulangi takarir secara otomatis tanpa batas atau sejumlah tertentu.
- **Menggunakan [resep](./guides/recipes.md) yang dapat disesuaikan** untuk membuat dan mengimpor prasetel imersi dengan fitur pemutaran asbplayer yang lengkap.
- **Terintegrasi dengan ekstensi peramban eksternal** melalui [API eksternal](./reference/external-api.md) ekstensi.
- **Memberi anotasi pada takarir** dengan bantuan alat seperti [Yomitan](https://yomitan.wiki/):
    - **Gaya kata** (warna, garis bawah, kerangka, dan sebagainya) berdasarkan status kata (belum dikumpulkan/tidak diketahui/sedang dipelajari, dan sebagainya) yang disinkronkan dari Anki, WaniKani, dan/atau dilacak secara lokal di asbplayer.
    - **Anotasi bacaan** untuk menampilkan bacaan di atas setiap kata atau berdasarkan statusnya.
    - **Anotasi aksen**, seperti aksen nada.
    - **Anotasi frekuensi** untuk menampilkan frekuensi berbasis peringkat di bawah setiap kata atau berdasarkan statusnya.
    - **Anotasi glosarium** untuk menampilkan definisi atau penjelasan singkat kata.
    - **Statistik dan pemahaman** tentang kata yang Anda ketahui dalam media saat ini.
    - **Pemutaran adaptif** yang menggunakan **mode pemutaran** dan data anotasi untuk mengoptimalkan pengalaman belajar Anda.
    - **Penjelajah kata** untuk mengelola kata lokal dan melihat kata yang disinkronkan dari sumber eksternal.
    - Banyak fitur lainnya untuk rilis mendatang! Beberapa fitur yang direncanakan meliputi:
        - **Penambangan otomatis** untuk kata yang belum dikumpulkan/tidak diketahui/sedang dipelajari.
        - **Pembuatan kartu Anki lengkap** untuk membuat kartu flash berkualitas tinggi dari takarir beranotasi.
        - **Statistik dan pemahaman** tentang kata yang Anda ketahui di berbagai media.

## Situs web dan ekstensi peramban {#a-website-and-browser-extension}

Untuk menyediakan asbplayer bagi sebanyak mungkin orang, asbplayer hadir dalam dua bentuk: <a href={project.urls.app}>situs web</a> yang berfungsi dengan berkas video lokal dan <a href={project.extension.chrome.storeUrl}>ekstensi peramban</a> yang berfungsi dengan video streaming. Keduanya dapat digunakan secara terpisah, tetapi juga bekerja bersama agar pengalaman menggunakan asbplayer terasa semulus mungkin.

## Mengapa menggunakan asbplayer? {#why-use-asbplayer}

- Anda ingin menonton video dengan takarir yang teksnya dapat dipilih.
- Anda ingin membuat kartu flash multimedia berkualitas tinggi dari sumber video dan takarir.
- Sumber video yang Anda gunakan tidak umum dan tidak didukung oleh alat serupa lainnya.
- Anda cukup terbiasa menggunakan alat. Kemungkinan besar Anda perlu menggabungkan asbplayer dengan alat lain (seperti aplikasi kamus) untuk melengkapi perangkat belajar bahasa Anda.
- Anda tidak ingin mengeluarkan uang. asbplayer gratis dan bersumber terbuka.
