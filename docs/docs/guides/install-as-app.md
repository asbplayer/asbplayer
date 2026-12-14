---
sidebar_position: 7
description: Install asbplayer as a progressive web app for offline use.
---

import project from '@site/src/project';

# Install as App (Offline) {#install-as-app}

The <a href={project.urls.app}>website</a> can be used offline thanks to PWA support via [vite-pwa](https://vite-pwa-org.netlify.app/). Updates are fetched the next time the website is accessed with an Internet connection.

## Add to home screen {#add-to-home-screen}

As a progressive web app, the website can be added to the home screen of your mobile device. Open your browser's menu (or Share menu on iOS) and tap **Add to Home Screen**.

## Open files with the app {#open-files}

Once installed, the app can receive video, audio, and subtitle files from outside the browser:

- **Android**: share a file from another app, such as your file manager, and pick asbplayer in the share sheet.
- **Desktop (Chrome and Edge)**: open a file with asbplayer from your file manager's **Open with** menu.

The files load as if you had selected them in the app. iOS supports neither, so select files from inside the app instead.
