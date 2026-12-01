---
sidebar_position: 10
---

# Sélection de la piste audio {#audio-track-selection}

## Sélecteur de sous-titres

Lorsque vous ouvrez une vidéo locale contenant plusieurs pistes audio, le sélecteur de sous-titres s’ouvre automatiquement. Vous pouvez le rouvrir avec **Charger des sous-titres** dans les commandes de lecture. Choisissez une piste audio en haut du sélecteur.

- **Défaut** laisse votre navigateur choisir la piste audio. S’il ne peut lire aucune des pistes, asbplayer peut en convertir une automatiquement.
- Lorsque vous choisissez une piste spécifique, asbplayer la convertit pour la lecture et mémorise votre choix lorsque vous restaurez votre dernière session.

Si le fichier contient une seule piste audio, elle apparaît comme unique option chaque fois que vous ouvrez le sélecteur. Une piste audio unique n’ouvre jamais le sélecteur d’elle-même.

## Commandes de lecture

Lorsque **Défaut** est sélectionné dans le sélecteur de sous-titres, cherchez le bouton **Sélectionner une piste audio**, représenté par une note de musique. Il apparaît lorsque votre navigateur propose au moins deux pistes et qu’asbplayer n’a pas besoin de convertir l’audio.

:::warning
Dans Chrome, le bouton de lecture nécessite l’option **Experimental Web Platform features** dans `chrome://flags`. L’activation de cette option peut causer de nombreux problèmes avec Chrome sur divers sites web. Le sélecteur de sous-titres fonctionne même si cette option est désactivée.
:::
