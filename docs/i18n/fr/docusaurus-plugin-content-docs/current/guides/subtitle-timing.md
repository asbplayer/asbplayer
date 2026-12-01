---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Synchronisation des sous-titres {#subtitle-timing}

Les fichiers de sous-titres ne sont souvent pas synchronisés avec la vidéo dans laquelle vous les chargez. asbplayer permet d’ajuster manuellement leur synchronisation.

## Keyboard shortcuts {#keyboard-shortcuts}

Le moyen le plus rapide d’ajuster la synchronisation est d’utiliser les [raccourcis clavier de décalage des sous-titres](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Deux groupes de raccourcis permettent de régler le décalage :

- `Ctrl + Left/Right` or `Shift + Left/Right`: Aligner l’horodatage actuel sur le sous-titre précédent ou suivant.
- `Ctrl + Shift + Left/Right`: Déplacer l’horodatage actuel de `100ms` vers la gauche ou la droite.

En général, procédez ainsi pour trouver le bon décalage :

1. Attendez qu’un personnage commence à parler.
2. Appuyez sur `Ctrl + Left/Right` jusqu’à ce que le sous-titre correspondant au dialogue du personnage apparaisse.
3. Appuyez sur `Ctrl + Shift + Right/Left` jusqu’à ce que le sous-titre soit parfaitement synchronisé avec le dialogue.

## Interface superposée {#overlay-ui}

L’interface superposée propose des boutons qui remplissent les mêmes fonctions que les raccourcis clavier ci-dessus.

1. Faites défiler la section la plus à droite jusqu’aux commandes du **milieu**.
2. Cliquez sur le bouton gauche ou droit pour aligner le sous-titre précédent ou suivant sur l’horodatage actuel.
3. Cliquez sur le bouton gauche ou droit et **maintenez-le enfoncé** pour déplacer l’horodatage actuel de `100ms` vers la gauche ou la droite.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
