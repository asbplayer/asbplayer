---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Wczytywanie napisów {#loading-subtitles}

Pierwszym krokiem do korzystania z asbplayera jest wczytanie napisów do źródła wideo.

## Wideo strumieniowe {#streaming-video}

1. Zainstaluj rozszerzenie z <a href={project.extension.chrome.storeUrl}>Google Web Store</a> w przeglądarkach opartych na Chromium, ze <a href={project.extension.firefox.storeUrl}>sklepu dodatków</a> Mozilli w przypadku Firefoksa lub z <a href={`${project.urls.repo}/releases/latest`}>wydania GitHub</a>.

    :::warning
    W Firefoksie asbplayer nie ma niektórych funkcji. Zobacz sekcję [Zgodność](../compatibility.md#extension).  
    :::

2. Kliknij ikonę 🧩 na pasku narzędzi przeglądarki → asbplayer → **Panel boczny**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Wyskakujące okno asbplayer otwarte z paska narzędzi przeglądarki z podpowiedzią przycisku Panel boczny"
        />
    </div>

3. Kliknij **Wczytaj napisy**, aby wczytać napisy do dowolnego wideo na bieżącej stronie.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Panel boczny asbplayera z wybranym przyciskiem Wczytaj napisy"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Okno dialogowe napisów asbplayera otwarte nad wideo z wybraną wykrytą ścieżką napisów"
        width={460}
    />
</div>

### Android {#android}

Zobacz [przewodnik po Androidzie](../guides/mobile.md#android).

## Pliki wideo {#video-files}

1. Otwórz <a href={project.urls.app}>stronę internetową</a>.
2. Przeciągnij pliki wideo i napisów na stronę.
