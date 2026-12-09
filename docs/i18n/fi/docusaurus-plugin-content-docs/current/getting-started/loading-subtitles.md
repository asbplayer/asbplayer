---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Lataa tekstitykset {#loading-subtitles}

Aloita asbplayerin käyttö lataamalla tekstitykset videolähteeseen.

## Suoratoistovideo {#streaming-video}

1. Asenna laajennus Google <a href={project.extension.chrome.storeUrl}>verkkokaupasta</a> Chromium-pohjaisiin selaimiin, Mozillan <a href={project.extension.firefox.storeUrl}>lisäosakaupasta</a> Firefoxiin tai <a href={`${project.urls.repo}/releases/latest`}>GitHub-julkaisusta</a>.

    :::warning
    Kaikki asbplayerin ominaisuudet eivät ole käytettävissä Firefoxissa. Katso [Yhteensopivuus](../compatibility.md#extension).  
    :::

2. Napsauta selaimen työkalupalkin 🧩-kuvaketta → asbplayer → **Sivupaneeli**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Selaimen työkalupalkista avattu asbplayer-ponnahdusikkuna, jossa näkyy Sivupaneeli-painikkeen työkaluvihje"
        />
    </div>

3. Lataa tekstitykset nykyisen sivun mihin tahansa videoon napsauttamalla **Lataa tekstitykset**.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="asbplayerin sivupaneeli, jossa Lataa tekstitykset -painike on valittuna"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Videon päällä avoinna oleva asbplayerin tekstitysvalintaikkuna, jossa havaittu tekstitysraita on valittuna"
        width={460}
    />
</div>

### Android {#android}

Katso [Android-opas](../guides/mobile.md#android).

## Videotiedostot {#video-files}

1. Avaa <a href={project.urls.app}>verkkosivusto</a>.
2. Vedä video- ja tekstitystiedostot verkkosivustoon.
