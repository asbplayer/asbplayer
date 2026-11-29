---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Sincronización de subtítulos {#subtitle-timing}

Es frecuente que los archivos de subtítulos no estén sincronizados con la fuente de vídeo en la que los cargas. Para corregirlo, asbplayer ofrece varias formas de ajustar manualmente la sincronización.

## Atajos de teclado {#keyboard-shortcuts}

La forma más rápida de corregir la sincronización es usar los [atajos de teclado para el desfase de subtítulos](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Hay dos grupos de atajos para ajustar el desfase:

- `Ctrl + Left/Right` o `Shift + Left/Right`: alinea la marca de tiempo actual con el subtítulo anterior o siguiente.
- `Ctrl + Shift + Left/Right`: desplaza la marca de tiempo actual `100ms` hacia atrás o hacia delante.

Lo más habitual es encontrar el desfase correcto de esta manera:

1. Espera a que un personaje empiece a hablar.
2. Pulsa `Ctrl + Left/Right` hasta que aparezca en pantalla el subtítulo que corresponde a lo que dice.
3. Pulsa `Ctrl + Shift + Right/Left` hasta que el subtítulo coincida exactamente con el diálogo.

## Interfaz superpuesta {#overlay-ui}

La interfaz superpuesta ofrece botones que realizan las mismas funciones que los atajos de teclado anteriores.

1. Desplázate por la sección situada más a la derecha hasta llegar al control **central**.
2. Haz clic en el botón izquierdo o derecho para alinear el subtítulo anterior o siguiente con la marca de tiempo actual.
3. Haz clic y **mantén pulsado** el botón izquierdo o derecho para desplazar la marca de tiempo actual `100ms` hacia atrás o hacia delante.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
