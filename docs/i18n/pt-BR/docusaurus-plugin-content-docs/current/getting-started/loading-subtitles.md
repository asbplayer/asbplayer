---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Carregar legendas {#loading-subtitles}

O primeiro passo para usar o asbplayer é carregar legendas em uma fonte de vídeo.

## Vídeo por streaming {#streaming-video}

1. Instale a extensão pela <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a> do Google para navegadores baseados no Chromium, pela <a href={project.extension.firefox.storeUrl}>loja de complementos</a> da Mozilla para o Firefox ou pela <a href={`${project.urls.repo}/releases/latest`}>versão do GitHub</a>.

    :::warning
    Alguns recursos do asbplayer não estão disponíveis no Firefox. Consulte a seção [Compatibilidade](../compatibility.md#extension).  
    :::

2. Clique no ícone 🧩 na barra de ferramentas do navegador → asbplayer → **Painel lateral**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Janela do asbplayer aberta pela barra de ferramentas do navegador, com a dica do botão Painel lateral"
        />
    </div>

3. Clique em **Carregar legendas** para carregar legendas em qualquer vídeo da página atual.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Painel lateral do asbplayer com o botão Carregar legendas selecionado"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Janela de legendas do asbplayer aberta sobre um vídeo, com uma faixa de legenda detectada selecionada"
        width={460}
    />
</div>

### Android {#android}

Consulte o [guia do Android](../guides/mobile.md#android).

## Arquivos de vídeo {#video-files}

1. Abra o <a href={project.urls.app}>site</a>.
2. Arraste os arquivos de vídeo e de legendas para o site.
