---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Untertitel laden {#loading-subtitles}

Der erste Schritt zur Verwendung von asbplayer ist, Untertitel zu einer Videoquelle zu laden.

## Streaming-Video {#streaming-video}

1. Installiere die Erweiterung über den <a href={project.extension.chrome.storeUrl}>Google Web Store</a> für Chromium-basierte Browser, den <a href={project.extension.firefox.storeUrl}>Mozilla-Add-on-Store</a> für Firefox oder über die <a href={`${project.urls.repo}/releases/latest`}>GitHub-Version</a>.

    :::warning
    Einige Funktionen von asbplayer fehlen in Firefox. Weitere Informationen findest du im Abschnitt [Kompatibilität](../compatibility.md#extension).  
    :::

2. Klicke in der Browser-Symbolleiste auf das 🧩-Symbol → asbplayer → **Seitenleiste**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Das asbplayer-Popup, geöffnet über die Browser-Symbolleiste, mit dem Tooltip der Schaltfläche Seitenleiste"
        />
    </div>

3. Klicke auf **Untertitel laden**, um Untertitel für ein beliebiges Video auf der aktuellen Seite zu laden.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Die asbplayer-Seitenleiste mit ausgewählter Schaltfläche Untertitel laden"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Der asbplayer-Untertiteldialog über einem Video mit ausgewählter erkannter Untertitelspur"
        width={460}
    />
</div>

### Android {#android}

Siehe die [Android-Anleitung](../guides/mobile.md#android).

## Videodateien {#video-files}

1. Öffne die <a href={project.urls.app}>Website</a>.
2. Ziehe Video- und Untertiteldateien auf die Website.
