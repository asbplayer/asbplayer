---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Untertitel laden {#loading-subtitles}

Der erste Schritt zur Verwendung von asbplayer ist, Untertitel für eine Videoquelle zu laden.

## Streaming-Videos {#streaming-video}

1. Installiere die Erweiterung aus dem Google-<a href={project.extension.chrome.storeUrl}>Web Store</a> für Chromium-basierte Browser, aus dem Mozilla-<a href={project.extension.firefox.storeUrl}>Add-on-Store</a> für Firefox oder über das <a href={`${project.urls.repo}/releases/latest`}>GitHub-Release</a>.

    :::warning
    Unter Firefox fehlen asbplayer einige Funktionen. Siehe den Abschnitt [Kompatibilität](../compatibility.md#extension).
    :::

2. Klicke in der Browser-Symbolleiste auf das 🧩-Symbol → asbplayer → **Seitenleiste öffnen**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Klicke auf **Untertitel laden**, um Untertitel in ein beliebiges Video auf der aktuellen Seite zu laden.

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

Siehe den [Android-Leitfaden](../guides/mobile.md#android).

## Videodateien {#video-files}

1. Öffnen Sie die <a href={project.urls.app}>Website</a>.
2. Ziehen Sie Video- und Untertiteldateien per Drag-and-drop auf die Website.
