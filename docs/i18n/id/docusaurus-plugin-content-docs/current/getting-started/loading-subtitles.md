---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Memuat takarir {#loading-subtitles}

Langkah pertama menggunakan asbplayer adalah memuat takarir ke sumber video.

## Video streaming {#streaming-video}

1. Instal ekstensi dari <a href={project.extension.chrome.storeUrl}>web store</a> Google untuk browser berbasis Chromium, <a href={project.extension.firefox.storeUrl}>toko add-on</a> Mozilla untuk Firefox, atau <a href={`${project.urls.repo}/releases/latest`}>rilis GitHub</a>.

    :::warning
    Beberapa fitur asbplayer tidak tersedia di Firefox. Lihat bagian [Kompatibilitas](../compatibility.md#extension).
    :::

2. Klik ikon 🧩 di bilah alat browser → asbplayer → **Buka Panel Samping**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Klik **Muat Takarir** untuk memuat takarir ke video apa pun di halaman saat ini.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="The asbplayer side panel with the Load Subtitles button selected"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="The asbplayer subtitle dialog opened over a video, with a detected subtitle track selected"
        width={460}
    />
</div>

### Android {#android}

Lihat [panduan Android](../guides/mobile.md#android).

## Berkas video {#video-files}

1. Buka <a href={project.urls.app}>situs web</a>.
2. Seret dan letakkan berkas video dan takarir ke situs web.
