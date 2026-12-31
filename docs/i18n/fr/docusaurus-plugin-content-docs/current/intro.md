---
sidebar_position: 1
---

import project from '@site/src/project';

# Qu’est-ce qu’asbplayer ? {#what-is-asbplayer}

## Un assistant pour apprendre les langues {#a-language-learning-assistant}

**asbplayer** est un assistant d’apprentissage des langues qui facilite cet apprentissage grâce aux vidéos sous-titrées. Son auteur l’a d’abord créé pour apprendre le japonais avec [AJATT](https://tatsumoto-ren.github.io/blog/whats-ajatt.html). L’outil s’est ensuite fait connaître au sein de la communauté d’apprentissage du japonais [Refold](https://refold.la/) comme outil de **sentence mining** et de gestion des **sous-titres**. Les fonctionnalités d’asbplayer continuent d’évoluer. Avec asbplayer, vous pouvez :

- **Créer facilement des cartes mémoire multimédias de qualité** à partir de vidéos sous-titrées.
- **Charger des sous-titres sélectionnables sur la plupart des sources vidéo**, y compris les services de streaming. Vous pouvez utiliser les **sous-titres détectés automatiquement** sur des services populaires comme Netflix et YouTube, ou vos propres **fichiers de sous-titres**. Un algorithme générique de détection permet aussi à asbplayer de repérer les sous-titres sur environ 85 % des autres services de streaming.
- **Naviguer dans les sous-titres** à l’aide d’une **liste de sous-titres**.
- **Utiliser des [raccourcis clavier](./reference/settings.md#keyboard-shortcuts) personnalisables** pour accéder à la plupart des fonctionnalités d’asbplayer.
- **Optimiser l’apprentissage des langues** grâce à des **modes de lecture** tels que :
    - **Lecture condensée** : ignorer les passages sans sous-titres.
    - **Lecture accélérée** : avancer rapidement dans les passages sans sous-titres.
    - **Pause automatique** : mettre automatiquement la lecture en pause au début ou à la fin de chaque sous-titre.
    - **Répétition** : répéter automatiquement les sous-titres indéfiniment ou un nombre de fois défini.
- **Utiliser des [recettes](./guides/recipes.md) personnalisables** pour créer et importer des préréglages d’immersion avec les nombreuses fonctions de lecture d’asbplayer.
- **Intégrer des extensions de navigateur externes** via l’[API externe](./reference/external-api.md) de l’extension.
- **Annoter les sous-titres** avec des outils tels que [Yomitan](https://yomitan.wiki/)
    - **Mise en forme des mots** (couleur, soulignement, contour, etc.) selon leur statut (non collecté, inconnu, en cours d’apprentissage, etc.), synchronisé depuis Anki ou WaniKani et/ou suivi localement dans asbplayer.
    - **Annotation de lecture** affichant la lecture au-dessus de chaque mot ou selon son statut.
    - **Annotation de l’accent**, notamment de l’accent tonal.
    - **Annotation de fréquence** affichant sous chaque mot son rang de fréquence ou une indication selon son statut.
    - **Annotation de glossaire** affichant une courte définition ou explication du mot.
    - **Statistiques et compréhension** des mots connus dans le média actuel.
    - **Lecture adaptative** qui utilise les **modes de lecture** et les annotations pour optimiser votre apprentissage.
    - **Navigateur de mots** pour gérer les mots locaux et consulter ceux synchronisés depuis des sources externes.
    - D’autres fonctionnalités sont prévues pour les prochaines versions, notamment :
        - **Extraction automatique** des mots non collectés, inconnus ou en cours d’apprentissage.
        - **Création avancée de cartes Anki** de qualité à partir de sous-titres annotés.
        - **Statistiques et compréhension** des mots connus dans plusieurs médias.

## Un site web et une extension de navigateur {#a-website-and-browser-extension}

Pour rendre asbplayer aussi accessible que possible, il existe sous deux formes : un <a href={project.urls.app}>site web</a> compatible avec les fichiers vidéo locaux et une <a href={project.extension.chrome.storeUrl}>extension de navigateur</a> compatible avec les vidéos en streaming. Chacune peut être utilisée indépendamment, mais elles fonctionnent ensemble pour offrir une expérience asbplayer fluide.

## Pourquoi utiliser asbplayer ? {#why-use-asbplayer}

- Vous voulez regarder des vidéos avec des sous-titres dont le texte peut être sélectionné.
- Vous voulez créer des cartes mémoire multimédias de qualité à partir de vidéos et de sous-titres.
- Les sources vidéo que vous utilisez sont peu connues et ne sont pas prises en charge par les outils similaires.
- Vous êtes à l’aise avec les outils numériques. Vous devrez probablement associer asbplayer à d’autres outils (comme une application de dictionnaire) pour disposer d’un ensemble complet d’outils d’apprentissage.
- Vous ne voulez pas payer. asbplayer est gratuit et open source.
