---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Sincronizzazione dei sottotitoli {#subtitle-timing}

Spesso i file dei sottotitoli non sono sincronizzati con la sorgente video su cui vengono caricati. Per risolvere il problema, asbplayer offre vari modi per regolare manualmente la temporizzazione dei sottotitoli.

## Scorciatoie da tastiera {#keyboard-shortcuts}

Il modo più rapido per correggere la temporizzazione dei sottotitoli è usare le [scorciatoie da tastiera per lo scostamento dei sottotitoli](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Sono disponibili due gruppi di scorciatoie per regolare lo scostamento dei sottotitoli:

- `Ctrl + Left/Right` o `Shift + Left/Right`: allinea la marca temporale corrente al sottotitolo precedente o successivo.
- `Ctrl + Shift + Left/Right`: sposta la marca temporale corrente di `100ms` a sinistra o a destra.

Di solito, per trovare lo scostamento corretto basta:

1. Aspettare che un personaggio inizi a parlare.
2. Premere `Ctrl + Left/Right` finché non appare sullo schermo il sottotitolo corrispondente al dialogo del personaggio.
3. Premere `Ctrl + Shift + Right/Left` finché il sottotitolo non è perfettamente sincronizzato con il dialogo.

## Interfaccia in sovrimpressione {#overlay-ui}

L'interfaccia in sovrimpressione offre pulsanti che svolgono le stesse funzioni delle scorciatoie da tastiera qui sopra.

1. Scorri la sezione più a destra fino ai controlli **centrali**.
2. Fai clic sul pulsante sinistro o destro per allineare il sottotitolo precedente o successivo alla marca temporale corrente.
3. Fai clic e **tieni premuto** il pulsante sinistro o destro per spostare la marca temporale corrente di `100ms` a sinistra o a destra.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
