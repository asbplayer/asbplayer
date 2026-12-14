---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Caricare i sottotitoli {#loading-subtitles}

Il primo passo per usare asbplayer è caricare i sottotitoli su una sorgente video.

## Video in streaming {#streaming-video}

1. Installa l'estensione dal <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a> di Google per i browser basati su Chromium, dallo <a href={project.extension.firefox.storeUrl}>store dei componenti aggiuntivi</a> di Mozilla per Firefox oppure dalla <a href={`${project.urls.repo}/releases/latest`}>release di GitHub</a>.

    :::warning
    Su Firefox mancano alcune funzionalità di asbplayer. Consulta la sezione [Compatibilità](../compatibility.md#extension).  
    :::

2. Fai clic sull'icona 🧩 nella barra degli strumenti del browser → asbplayer → **Pannello laterale**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Popup di asbplayer aperto dalla barra degli strumenti del browser, con la descrizione del pulsante Pannello laterale"
        />
    </div>

3. Fai clic su **Carica sottotitoli** per caricarli su qualsiasi video della pagina corrente.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Pannello laterale di asbplayer con il pulsante Carica sottotitoli selezionato"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Finestra dei sottotitoli di asbplayer aperta sopra un video, con una traccia di sottotitoli rilevata selezionata"
        width={460}
    />
</div>

### Android {#android}

Consulta la [guida per Android](../guides/mobile.md#android).

## File video {#video-files}

1. Apri il <a href={project.urls.app}>sito web</a>.
2. Trascina i file video e i file dei sottotitoli nel sito.
