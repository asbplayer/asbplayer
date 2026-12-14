---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android et iOS {#mobile}

L'expérience étant plus limitée que sur ordinateur, l'utilisation d'asbplayer reste possible sur les appareils Android et iOS.

## Site web {#website}

Le <a href={project.urls.app}>site web</a> fonctionne sur Android comme sur iOS. Sur les appareils mobiles, l'**interface superposée** s'affiche en haut de la vidéo lorsqu'elle est en pause, avec des gestes tactiles pour contrôler la lecture et la navigation.

Le site web peut également être installé sur l'écran d'accueil comme application web progressive pour une utilisation hors ligne. Consultez [Installer comme application (hors ligne)](./install-as-app.md#add-to-home-screen) pour configurer la PWA.

:::note
Safari sur iOS ne prend pas en charge les références persistantes aux fichiers locaux (l'API File System Access). **Restaurer la dernière session** ne peut donc pas rouvrir automatiquement les fichiers vidéo locaux après la fermeture de l'application. Sélectionnez de nouveau le fichier vidéo dans l'app Fichiers au début d'une nouvelle session.
:::

### Commandes multimédias et lecture en arrière-plan {#media-controls}

La vidéo apparaît dans les commandes multimédias de votre appareil, notamment l'écran verrouillé, le Centre de contrôle sur iOS ou la notification multimédia sur Android, avec son titre et une image extraite de la vidéo. De là, vous pouvez lire, mettre en pause, parcourir la vidéo et avancer ou reculer selon l'[intervalle de recherche](../reference/settings.md#seek-interval-seconds) configuré. La lecture continue lorsque vous passez à une autre application ou verrouillez l'écran.

:::note
Sur iOS, la lecture depuis les commandes multimédias lorsque l'application est en arrière-plan ne fonctionne plus une fois que la vidéo est en pause depuis plus de quelques secondes, que vous l'ayez mise en pause dans l'application ou depuis les commandes multimédias. Les commandes multimédias indiquent que la vidéo est en cours de lecture, mais il n'y a pas de son et la vidéo n'avance pas. Ouvrez l'application, puis mettez en pause et relancez la lecture pour continuer. Il s'agit d'un [bug WebKit](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Image dans l'image {#picture-in-picture}

Lorsque le navigateur le prend en charge, les commandes du bas affichent un bouton **PiP** qui place la vidéo dans une fenêtre flottante, pour que vous puissiez continuer à regarder tout en utilisant d'autres applications.

### Gestes vidéo {#video-gestures}

- **Touchez une fois** la vidéo (ou les bandes noires) pour lancer ou mettre en pause la lecture.
- **Touchez deux fois à gauche ou à droite** (dans les 35 % extérieurs de l'écran) pour reculer ou avancer selon l'intervalle de [recherche](../reference/settings.md#seek-interval-seconds) configuré, sans mettre la lecture en pause. Les autres touches rapides du même côté s'accumulent.
- **Balayez vers la gauche ou la droite** pour accéder au début du sous-titre précédent (balayage vers la gauche) ou suivant (balayage vers la droite).
- **Touchez un sous-titre ou un mot** pour afficher ses annotations au survol (par exemple, les lectures affichées uniquement au survol, les définitions contextuelles, les surlignages ou les sous-titres floutés). Touchez un autre mot pour changer de sélection, ou touchez de nouveau ou en dehors du sous-titre pour fermer les annotations.
- **Faites glisser la chronologie** dans les commandes du bas pour parcourir la vidéo avec un aperçu de l'horodatage en temps réel (la navigation s'effectue lorsque vous relâchez).
- **Déplacez ou redimensionnez le masque de flou** par toucher lorsque le flou des sous-titres incrustés est activé.

### Interface mobile {#mobile-overlay}

La pastille de l'interface mobile apparaît en haut de la vidéo lorsque la lecture est en pause (ou pendant un enregistrement).

- **Balayez vers le haut ou vers le bas** sur l'affichage central pour passer d'un mode à l'autre :
    1. **Horodatage actuel** (`0:00`)
    2. **Décalage des sous-titres** (`±0.00`)
    3. **Vitesse de lecture** (`×1.00`)
- **Touchez l'affichage du décalage ou de la vitesse de lecture** pour saisir une valeur exacte.
- **Touchez `<` ou `>`** à côté de l'affichage :
    - En mode **horodatage**, accédez au sous-titre précédent ou suivant (ou avancez selon l'intervalle de [recherche](../reference/settings.md#seek-interval-seconds) configuré si aucun sous-titre n'est chargé).
    - En mode **décalage des sous-titres**, réglez le décalage pour aligner le sous-titre précédent ou suivant sur l'horodatage actuel.
    - En mode **vitesse de lecture**, diminuez ou augmentez la vitesse selon le [pas de réglage de la vitesse de lecture](../reference/settings.md#playback-speed-adjust-step) configuré.
- **Maintenez `<` ou `>` enfoncé** pour régler le décalage des sous-titres par incréments répétés de ±100 ms (en mode décalage) ou la vitesse de lecture selon le [pas de réglage de la vitesse de lecture](../reference/settings.md#playback-speed-adjust-step) configuré (en mode vitesse).
- **Boutons d'action** de la pastille :
    - **Miner / Enregistrer** : touchez pour miner le sous-titre actuel (ou démarrer/arrêter l'enregistrement manuel lorsqu'aucun sous-titre n'est chargé ou pendant un enregistrement). **Maintenez le bouton enfoncé** pour ouvrir le menu de capture (**Démarrer l'enregistrement**, même si des sous-titres sont chargés, **Copier** le sous-titre actuel et **Capture d'écran** pour remplacer l'image de la dernière carte minée par l'image actuelle).
    - **Sous-titres** : touchez pour activer ou désactiver tous les sous-titres. Lorsque plusieurs pistes sont chargées, **maintenez le bouton enfoncé** pour activer ou désactiver des pistes de sous-titres vidéo individuelles.
    - **Modes de lecture et recettes** : touchez pour changer de mode de lecture ou de recette.
    - **Statut du mot** (apparaît après avoir touché un mot sur une piste où [**Activer la collecte de mots depuis les sous-titres**](../reference/settings.md#enable-word-collection-from-subtitles) est activé) : touchez l'icône d'étiquette pour définir le statut du mot ou activer/désactiver **Ignoré**.

### Liste des sous-titres {#subtitle-list}

En mode portrait, la liste des sous-titres s'affiche sous la vidéo ; en mode paysage, elle s'affiche à côté. Dans les deux orientations, elle peut être activée ou désactivée depuis les commandes vidéo.

- **Touchez un sous-titre** pour y accéder. Toucher un mot affiche ses annotations au survol. Lorsque [**Activer la collecte de mots depuis les sous-titres**](../reference/settings.md#enable-word-collection-from-subtitles) est activé, un bouton d'étiquette apparaît aussi dans le coin pour définir son statut ou activer/désactiver **Ignoré**. Un appui long avec un seul doigt conserve la sélection de texte native (pour Copier ou Rechercher).
- **Posez deux doigts** sur une ligne de sous-titre et maintenez-les pour activer le mode de sélection multiple, puis **touchez d'autres lignes** pour les sélectionner ou les désélectionner tout en faisant défiler normalement avec un doigt. Touchez **Miner** dans la barre supérieure pour miner ensemble la plage sélectionnée, ou touchez **Annuler** (ou désélectionnez la dernière ligne) pour quitter.
- **Faites glisser trois doigts** sur la liste des sous-titres (ou faites glisser son bord) pour la redimensionner (vers le haut ou le bas en mode portrait, vers la gauche ou la droite en mode paysage). En mode portrait, le glissement s'arrête sur la hauteur correspondant au rapport hauteur/largeur, mais vous pouvez continuer dans les deux sens ; en mode paysage, le rétrécissement s'arrête lorsque la vidéo est alignée sur l'écran.
- **Maintenez trois doigts** sur la liste des sous-titres pour ouvrir la barre de recherche **Rechercher** (l'équivalent tactile de `Ctrl+F` / `Cmd+F`).

## Se connecter à AnkiConnect et Yomitan sur un PC {#connecting-to-pc}

Sur Android, vous pouvez exécuter [AnkiConnect Android](#anki-integration) directement sur votre appareil. Si cela ne fonctionne pas, si vous préférez miner vers Anki sur votre ordinateur, si vous utilisez iOS ou si vous souhaitez utiliser les [annotations](./annotation.md) via [yomitan-api](https://github.com/yomidevs/yomitan-api), vous pouvez connecter asbplayer mobile à AnkiConnect et à `yomitan-api` exécutés sur votre PC.

La méthode la plus simple et la plus fiable consiste à utiliser [Tailscale](https://tailscale.com/). Le service est gratuit pour un usage personnel, fonctionne de manière constante à la maison comme à distance, fournit automatiquement HTTPS et est bien plus sûr que l'exposition directe de ports locaux.

1. Installez Tailscale et connectez-vous sur votre PC et votre appareil mobile, puis activez les certificats HTTPS dans la console d'administration Tailscale.
2. Sur votre PC, exposez AnkiConnect (`8765`) et, éventuellement, `yomitan-api` (`19633`) via HTTPS sur votre tailnet :

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (pour les annotations)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Sur votre appareil mobile (avec Tailscale connecté), ouvrez les paramètres d'asbplayer et définissez [**URL AnkiConnect**](../reference/settings.md#ankiconnect-url) et [**URL de l'API Yomitan**](../reference/settings.md#yomitan-api-url) sur les URL `https://<machine>.<tailnet>.ts.net:8765` et `:19633` affichées par `tailscale serve`.
4. Configurez Tailscale sur votre PC en mode sans surveillance afin qu'il continue à fonctionner automatiquement au démarrage. N'oubliez pas qu'**Anki** doit rester ouvert pour AnkiConnect et que votre **navigateur de bureau** doit fonctionner pour `yomitan-api`.

:::note
Une connexion directe sans outil comme Tailscale (par exemple, via une adresse IP de réseau local) nécessite une configuration supplémentaire, ne fonctionne pas à distance sans redirection de ports et peut être bloquée par les règles de contenu mixte du navigateur, car le site asbplayer utilise HTTPS.
:::

## Android {#android}

Les extensions de navigateur et AnkiConnect Android sont réservés aux appareils Android.

### Extension {#extension}

:::warning
**De nombreuses fonctionnalités sont absentes** : le **panneau latéral**, les **captures d'écran** et l'**interface WebSocket**. Consultez la section [compatibilité](../compatibility.md#browsers-and-features) pour voir les fonctionnalités prises en charge ou non par chaque navigateur.
:::

Comme sur le site web, l'**interface superposée** est le principal moyen d'interagir avec l'extension asbplayer. Le panneau latéral étant absent, **les sous-titres se chargent en sélectionnant le bouton asbplayer dans le menu des extensions du navigateur**. Un clavier (Bluetooth) n'est pas nécessaire, mais il peut être très utile si vous préférez utiliser les [raccourcis clavier](../reference/settings.md#keyboard-shortcuts) avec l'extension.

Voici les navigateurs Android sur lesquels asbplayer peut être installé.

#### Firefox pour Android {#firefox-for-android}

Installez asbplayer depuis la <a href={project.extension.firefoxAndroid.storeUrl}>page AMO</a>. Firefox pour Android présente les mêmes limites que Firefox : il ne permet pas d'enregistrer l'audio des flux protégés par DRM.

#### Edge Canary {#edge-canary}

Edge Canary est un autre navigateur mobile basé sur Chromium qui peut exécuter des extensions. À la date de rédaction, asbplayer sur Edge Canary ne prend pas en charge l'enregistrement audio.
Pour installer asbplayer sur Edge Canary :

1. Téléchargez le fichier `crx` d'asbplayer depuis la <a href={`${project.urls.repo}/releases/latest`}>page des versions</a>.
2. Si ce n'est pas déjà fait, activez le mode développeur dans les paramètres d'Edge Canary en ouvrant « À propos de Microsoft Edge » et en appuyant plusieurs fois sur le numéro de version.
3. Dans **Options pour les développeurs**, appuyez sur **Installation d'extension par crx** et sélectionnez le fichier `crx` téléchargé.

#### Kiwi Browser (abandonné) {#kiwi-browser-discontinued}

Kiwi Browser est un navigateur mobile basé sur Chromium qui peut exécuter des extensions. Son développement a toutefois été interrompu et la seule manière de l'installer est depuis sa [page GitHub](https://github.com/kiwibrowser/src.next/releases). Une fois Kiwi Browser installé, vous pouvez installer asbplayer depuis le <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a>.

### Intégration Anki {#anki-integration}

Installez [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) pour utiliser Anki localement sur l'appareil, ou consultez [Se connecter à AnkiConnect et Yomitan sur un PC](#connecting-to-pc) si vous préférez vous connecter à Anki sur ordinateur.
