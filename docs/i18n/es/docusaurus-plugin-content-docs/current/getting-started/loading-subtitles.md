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
    Algunas funciones de asbplayer no están disponibles en Firefox. Consulta la sección [Compatibilidad](../compatibility.md#extension).  
    :::

2. Haz clic en el icono 🧩 de la barra de herramientas del navegador → asbplayer → **Panel lateral**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Ventana emergente de asbplayer abierta desde la barra de herramientas del navegador, con la información emergente del botón Panel lateral"
        />
    </div>

3. Haz clic en **Cargar subtítulos** para cargarlos en cualquier vídeo de la página actual.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Panel lateral de asbplayer con el botón Cargar subtítulos seleccionado"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Diálogo de subtítulos de asbplayer abierto sobre un vídeo, con una pista de subtítulos detectada seleccionada"
        width={460}
    />
</div>

### Android {#android}

Consulta la [guía de Android](../guides/mobile.md#android).

## Archivos de vídeo {#video-files}

1. Abre el <a href={project.urls.app}>sitio web</a>.
2. Arrastra los archivos de vídeo y subtítulos al sitio web.
