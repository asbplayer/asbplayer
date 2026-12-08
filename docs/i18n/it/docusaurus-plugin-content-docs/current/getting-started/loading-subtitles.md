---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Caricare i sottotitoli {#loading-subtitles}

Il primo passo per usare asbplayer è caricare i sottotitoli su una sorgente video.

## Video in streaming {#streaming-video}

1. Installa l’estensione dal <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a> di Google per i browser basati su Chromium, dal <a href={project.extension.firefox.storeUrl}>negozio di componenti aggiuntivi</a> di Mozilla per Firefox o dalla <a href={`${project.urls.repo}/releases/latest`}>release su GitHub</a>.

    :::warning
    Su Firefox alcune funzionalità di asbplayer non sono disponibili. Consulta la sezione [Compatibilità](../compatibility.md#extension).
    :::

2. Fai clic sull’icona 🧩 nella barra degli strumenti del browser → asbplayer → **Apri pannello laterale**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Fai clic su **Carica sottotitoli** per caricare i sottotitoli in qualsiasi video della pagina corrente.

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

Consulta la [guida per Android](../guides/mobile.md#android).

## File video {#video-files}

1. Apri il <a href={project.urls.app}>sito web</a>.
2. Trascina i file video e i file dei sottotitoli sul sito web.
