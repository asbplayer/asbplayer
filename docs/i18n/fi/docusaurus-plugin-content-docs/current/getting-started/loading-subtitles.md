---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Tekstitysten lataaminen {#loading-subtitles}

asbplayerin käytön ensimmäinen vaihe on tekstitysten lataaminen videolähteeseen.

## Suoratoistovideo {#streaming-video}

1. Asenna laajennus Googlen <a href={project.extension.chrome.storeUrl}>verkkokaupasta</a> Chromium-pohjaisille selaimille, Mozillan <a href={project.extension.firefox.storeUrl}>lisäosakaupasta</a> Firefoxille tai <a href={`${project.urls.repo}/releases/latest`}>GitHub-julkaisusta</a>.

    :::warning
    asbplayerista puuttuu joitakin ominaisuuksia Firefoxissa. Katso [Yhteensopivuus](../compatibility.md#extension)-osio.
    :::

2. Napsauta selaimen työkalupalkin 🧩-kuvaketta → asbplayer → **Avaa sivupaneeli**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Napsauta **Lataa tekstitykset**, niin tekstitykset ladataan mille tahansa nykyisen sivun videolle.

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

Katso [Android-opas](../guides/mobile.md#android).

## Videotiedostot {#video-files}

1. Avaa <a href={project.urls.app}>verkkosivusto</a>.
2. Vedä video- ja tekstitystiedostot verkkosivustolle.
