---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Memuat subtitle {#loading-subtitles}

Langkah pertama untuk menggunakan asbplayer adalah memuat subtitle ke sumber video.

## Video streaming {#streaming-video}

1. Pasang ekstensi dari <a href={project.extension.chrome.storeUrl}>web store</a> Google untuk browser berbasis Chromium, <a href={project.extension.firefox.storeUrl}>toko add-on</a> Mozilla untuk Firefox, atau <a href={`${project.urls.repo}/releases/latest`}>rilis GitHub</a>.

    :::warning
    Beberapa fitur asbplayer tidak tersedia di Firefox. Lihat bagian [Kompatibilitas](../compatibility.md#extension).  
    :::

2. Klik ikon 🧩 di toolbar browser → asbplayer → **Panel Samping**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Popup asbplayer dibuka dari toolbar browser, dengan tooltip tombol Panel Samping"
        />
    </div>

3. Klik **Muat Subtitle** untuk memuat subtitle ke video apa pun di halaman saat ini.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Panel samping asbplayer dengan tombol Muat Subtitle dipilih"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Dialog subtitle asbplayer terbuka di atas video, dengan trek subtitle terdeteksi yang dipilih"
        width={460}
    />
</div>

### Android {#android}

Lihat [panduan Android](../guides/mobile.md#android).

## File video {#video-files}

1. Buka <a href={project.urls.app}>situs web</a>.
2. Seret file video dan subtitle ke situs web.
