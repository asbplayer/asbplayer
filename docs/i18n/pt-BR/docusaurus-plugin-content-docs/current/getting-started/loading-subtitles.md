---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Carregar legendas {#loading-subtitles}

O primeiro passo para usar o asbplayer é carregar legendas em uma fonte de vídeo.

## Vídeo por streaming {#streaming-video}

1. Instale a extensão pela <a href={project.extension.chrome.storeUrl}>loja virtual</a> do Google para navegadores baseados no Chromium, pela <a href={project.extension.firefox.storeUrl}>loja de complementos</a> da Mozilla para Firefox ou pelo <a href={`${project.urls.repo}/releases/latest`}>lançamento no GitHub</a>.

    :::warning
    O asbplayer não tem alguns recursos no Firefox. Consulte a seção de [Compatibilidade](../compatibility.md#extension).
    :::

2. Clique no ícone 🧩 na barra de ferramentas do navegador → asbplayer → **Abrir painel lateral**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Clique em **Carregar legendas** para carregar legendas em qualquer vídeo da página atual.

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

Consulte o [guia para Android](../guides/mobile.md#android).

## Arquivos de vídeo {#video-files}

1. Abra o <a href={project.urls.app}>site</a>.
2. Arraste os arquivos de vídeo e legenda para o site.
