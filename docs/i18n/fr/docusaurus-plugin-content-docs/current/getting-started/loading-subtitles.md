---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Charger des sous-titres {#loading-subtitles}

La première étape pour utiliser asbplayer consiste à charger des sous-titres sur une source vidéo.

## Vidéo en streaming {#streaming-video}

1. Installez l’extension depuis le <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a> de Google pour les navigateurs basés sur Chromium, le <a href={project.extension.firefox.storeUrl}>catalogue de modules</a> de Mozilla pour Firefox ou la <a href={`${project.urls.repo}/releases/latest`}>version publiée sur GitHub</a>.

    :::warning
    Certaines fonctionnalités d’asbplayer ne sont pas disponibles dans Firefox. Consultez la section [Compatibilité](../compatibility.md#extension).
    :::

2. Cliquez sur l’icône 🧩 dans la barre d’outils du navigateur → asbplayer → **Ouvrir le panneau latéral**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Cliquez sur **Charger les sous-titres** pour charger des sous-titres dans n’importe quelle vidéo de la page actuelle.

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

Consultez le [guide Android](../guides/mobile.md#android).

## Fichiers vidéo {#video-files}

1. Ouvrez le <a href={project.urls.app}>site web</a>.
2. Faites glisser les fichiers vidéo et de sous-titres sur le site web.
