---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Cargar subtítulos {#loading-subtitles}

El primer paso para usar asbplayer es cargar subtítulos en una fuente de vídeo.

## Vídeo en streaming {#streaming-video}

1. Instala la extensión desde la <a href={project.extension.chrome.storeUrl}>tienda web</a> de Google para navegadores basados en Chromium, la <a href={project.extension.firefox.storeUrl}>tienda de complementos</a> de Mozilla para Firefox o desde la <a href={`${project.urls.repo}/releases/latest`}>versión de GitHub</a>.

    :::warning
    asbplayer no incluye algunas funciones en Firefox. Consulta la sección de [compatibilidad](../compatibility.md#extension).
    :::

2. Haz clic en el icono 🧩 de la barra de herramientas del navegador → asbplayer → **Abrir panel lateral**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Haz clic en **Cargar subtítulos** para cargarlos en cualquier vídeo de la página actual.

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

Consulta la [guía de Android](../guides/mobile.md#android).

## Archivos de vídeo {#video-files}

1. Abre el <a href={project.urls.app}>sitio web</a>.
2. Arrastra los archivos de vídeo y subtítulos al sitio web.
