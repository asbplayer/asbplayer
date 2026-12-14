---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Charger des sous-titres {#loading-subtitles}

La première étape pour utiliser asbplayer consiste à charger des sous-titres sur une source vidéo.

## Vidéo en streaming {#streaming-video}

1. Installez l'extension depuis le <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a> de Google pour les navigateurs basés sur Chromium, depuis le <a href={project.extension.firefox.storeUrl}>site des modules complémentaires</a> de Mozilla pour Firefox, ou depuis la <a href={`${project.urls.repo}/releases/latest`}>version publiée sur GitHub</a>.

    :::warning
    Certaines fonctionnalités d'asbplayer ne sont pas disponibles sur Firefox. Consultez la section [Compatibilité](../compatibility.md#extension).  
    :::

2. Cliquez sur l'icône 🧩 dans la barre d'outils du navigateur → asbplayer → **Panneau latéral**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Fenêtre contextuelle asbplayer ouverte depuis la barre d'outils du navigateur, avec l'info-bulle du bouton Panneau latéral"
        />
    </div>

3. Cliquez sur **Charger des sous-titres** pour charger des sous-titres sur n'importe quelle vidéo de la page actuelle.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Panneau latéral d'asbplayer avec le bouton Charger des sous-titres sélectionné"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Boîte de dialogue des sous-titres d'asbplayer ouverte sur une vidéo, avec une piste de sous-titres détectée sélectionnée"
        width={460}
    />
</div>

### Android {#android}

Consultez le [guide Android](../guides/mobile.md#android).

## Fichiers vidéo {#video-files}

1. Ouvrez le <a href={project.urls.app}>site web</a>.
2. Faites glisser les fichiers vidéo et de sous-titres sur le site web.
