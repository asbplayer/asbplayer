---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Untertitel-Timing {#subtitle-timing}

Untertiteldateien sind häufig nicht mit der Videoquelle synchronisiert, in die Sie sie laden. Um das auszugleichen, bietet asbplayer Möglichkeiten, das Timing der Untertitel manuell anzupassen.

## Tastaturkürzel {#keyboard-shortcuts}

Am schnellsten lässt sich das Untertitel-Timing mit den [Tastaturkürzeln für den Untertitelversatz](../reference/settings.md#subtitle-offset-keyboard-shortcuts) korrigieren. Es gibt zwei Gruppen von Kürzeln zum Anpassen des Untertitelversatzes:

- `Ctrl + Left/Right` oder `Shift + Left/Right`: Richtet den aktuellen Zeitstempel am linken oder rechten Untertitel aus.
- `Ctrl + Shift + Left/Right`: Verschiebt den aktuellen Zeitstempel um `100ms` nach links oder rechts.

Meist finden Sie den richtigen Versatz so:

1. Warten Sie, bis eine Figur zu sprechen beginnt.
2. Drücken Sie `Ctrl + Left/Right`, bis der zur Äußerung der Figur passende Untertitel auf dem Bildschirm erscheint.
3. Drücken Sie `Ctrl + Shift + Right/Left`, bis das Timing des Untertitels genau mit der Äußerung übereinstimmt.

## Overlay-Oberfläche {#overlay-ui}

Die Overlay-Oberfläche bietet Schaltflächen mit denselben Funktionen wie die oben genannten Tastaturkürzel.

1. Scrollen Sie im rechten Bereich zum **mittleren** Steuerelement.
2. Klicken Sie auf die linke oder rechte Schaltfläche, um den linken oder rechten Untertitel am aktuellen Zeitstempel auszurichten.
3. Klicken Sie auf die linke oder rechte Schaltfläche und **halten Sie sie gedrückt**, um den aktuellen Zeitstempel um `100ms` nach links oder rechts zu verschieben.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
