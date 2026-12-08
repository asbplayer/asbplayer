---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Wczytywanie napisów {#loading-subtitles}

Pierwszym krokiem w korzystaniu z asbplayera jest wczytanie napisów do źródła wideo.

## Wideo strumieniowe {#streaming-video}

1. Zainstaluj rozszerzenie z <a href={project.extension.chrome.storeUrl}>sklepu Google</a> dla przeglądarek opartych na Chromium, ze <a href={project.extension.firefox.storeUrl}>sklepu dodatków Mozilla</a> dla Firefoksa lub z <a href={`${project.urls.repo}/releases/latest`}>wydania w serwisie GitHub</a>.

    :::warning
    W Firefoksie asbplayer nie ma niektórych funkcji. Zobacz sekcję [Kompatybilność](../compatibility.md#extension).
    :::

2. Kliknij ikonę 🧩 na pasku narzędzi przeglądarki → asbplayer → **Otwórz panel boczny**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Kliknij **Wczytaj napisy**, aby wczytać napisy do dowolnego filmu na bieżącej stronie.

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

Zobacz [przewodnik po Androidzie](../guides/mobile.md#android).

## Pliki wideo {#video-files}

1. Otwórz <a href={project.urls.app}>stronę</a>.
2. Przeciągnij pliki wideo i napisów na stronę.
