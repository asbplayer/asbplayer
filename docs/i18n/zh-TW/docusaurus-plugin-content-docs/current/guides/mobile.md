---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android & iOS {#mobile}

While the UX is more limited than on desktop, it's possible to use asbplayer on Android and iOS devices.

## Website {#website}

The <a href={project.urls.app}>website</a> can be used on both Android and iOS. On mobile devices, the **Overlay UI** is displayed at the top of the video when paused alongside touch gestures for playback and seeking.

As a progressive web app, the website can also be installed to your home screen for offline use. See [Install as App (Offline)](./install-as-app.md#add-to-home-screen) for PWA setup.

:::note
iOS Safari does not support persistent local file handles (the File System Access API), so **Restore last session** cannot automatically reopen local video files after closing the app. Select the video file again from the Files app when starting a new session.
:::

### Media controls and background playback {#media-controls}

The video appears in your device's media controls, such as the lock screen, Control Center on iOS, or the media notification on Android, showing its title and a frame from the video. From there you can play, pause, scrub, and seek backward or forward by the configured [Seek interval](../reference/settings.md#seek-interval-seconds). Playback continues when you switch to another app or lock the screen.

:::note
On iOS, playing from the media controls while the app is in the background doesn't work once the video has been paused for more than a few seconds, whether you paused it in the app or from the media controls. The media controls show it playing, but there is no sound and the video doesn't advance. Open the app, then pause and play to continue. This is a [WebKit bug](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Picture-in-picture {#picture-in-picture}

When the browser supports it, the bottom controls show a **PiP** button that moves the video into a floating window, so you can keep watching while using other apps.

### Video gestures {#video-gestures}

- **Single tap** on the video (or letterbox area) toggles play and pause.
- **Double tap left or right** (outer 35% of the screen) seeks backward or forward by the configured [Seek interval](../reference/settings.md#seek-interval-seconds) without pausing playback. Additional rapid taps on the same side accumulate continuously.
- **Swipe left or right** seeks to the start of the previous (swipe left) or next (swipe right) subtitle.
- **Tap a subtitle or word** to reveal hover annotations (such as hover-only readings, gloss popups, highlights, or blurred subtitles). Tap another word to switch, or tap again or outside the subtitle to dismiss.
- **Drag the timeline** in the bottom controls to scrub with a live timestamp preview (seeks when you release).
- **Drag or resize the blur mask** with touch when hardsub blur is enabled.

### Mobile overlay {#mobile-overlay}

The mobile overlay pill appears at the top of the video whenever playback is paused (or while recording).

- **Swipe up or down** on the center readout to switch between three modes:
    1. **Current timestamp** (`0:00`)
    2. **Subtitle offset** (`±0.00`)
    3. **Playback rate** (`×1.00`)
- **Tap the offset or playback rate readout** to type an exact value directly.
- **Tap `<` or `>`** next to the readout:
    - In **timestamp** mode, seeks to the previous or next subtitle (or by the configured [Seek interval](../reference/settings.md#seek-interval-seconds) when no subtitles are loaded).
    - In **subtitle offset** mode, shifts the subtitle offset to align the previous or next subtitle to the current timestamp.
    - In **playback rate** mode, decreases or increases playback speed by the configured [Playback speed adjust step](../reference/settings.md#playback-speed-adjust-step).
- **Press and hold `<` or `>`** to repeatedly adjust subtitle offset by ±100ms (in offset mode) or playback speed by the configured [Playback speed adjust step](../reference/settings.md#playback-speed-adjust-step) (in playback rate mode).
- **Action buttons** on the pill:
    - **Mine / Record**: Tap to mine the current subtitle (or start/stop manual recording when no subtitles are loaded or while recording). **Press and hold** to open the capture menu (**Start Recording** even when subtitles are loaded, **Copy** the current subtitle, and **Screenshot** to override the last mined card's screenshot with the current frame).
    - **Subtitles**: Tap to toggle all subtitles on or off. When multiple subtitle tracks are loaded, **press and hold** to toggle individual video subtitle tracks.
    - **Playback modes & recipes**: Tap to switch playback modes and recipes.
    - **Word status** (appears after tapping a word on a track with [**Enable word collection from subtitles**](../reference/settings.md#enable-word-collection-from-subtitles) enabled): Tap the tag icon to mark the word's status or toggle **Ignored**.

### Subtitle list {#subtitle-list}

In portrait, the subtitle list stacks below the video; in landscape, it appears beside the video. In either orientation it can be toggled from the video controls.

- **Tap a subtitle** to seek to it. Tapping a word reveals its hover annotations. With [**Enable word collection from subtitles**](../reference/settings.md#enable-word-collection-from-subtitles) enabled, it also shows a tag button in the corner to mark its status or toggle **Ignored**. A single-finger long-press still uses native text selection (for Copy or Look Up).
- **Hold two fingers** on a subtitle row to enter multi-select mode, then **tap additional rows** to select or deselect them while scrolling normally with one finger. Tap **Mine** in the top bar to mine the selected range together, or **Cancel** (or unselect the last row) to exit.
- **Drag with three fingers** anywhere on the subtitle list (or drag its edge) to resize it (up or down in portrait, left or right in landscape). In portrait, dragging snaps to the flush aspect-ratio height while still allowing you to adjust past in either direction; in landscape, shrinking stops once the video is flush with the display.
- **Hold three fingers** on the subtitle list to open the **Find** search bar (the touch equivalent of `Ctrl+F` / `Cmd+F`).

## Connecting to AnkiConnect and Yomitan on a PC {#connecting-to-pc}

On Android, you can run [AnkiConnect Android](#anki-integration) directly on your device. If that doesn't work for you, if you prefer mining to your desktop Anki, if you're on iOS, or if you want [annotation](./annotation.md) support via [yomitan-api](https://github.com/yomidevs/yomitan-api), you can connect mobile asbplayer to AnkiConnect and `yomitan-api` running on your PC.

The easiest and most reliable way to do this is with [Tailscale](https://tailscale.com/). It is free for personal use, works consistently both at home and remotely, provides HTTPS automatically, and is far more secure than exposing local ports directly.

1. Install and sign in to [Tailscale](https://tailscale.com/) on both your PC and your mobile device, and enable HTTPS certificates in your Tailscale admin console.
2. On your PC, expose AnkiConnect (`8765`) and, optionally, `yomitan-api` (`19633`) over HTTPS on your tailnet:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (for annotations)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. On your mobile device (with Tailscale connected), open asbplayer's settings and set [**AnkiConnect URL**](../reference/settings.md#ankiconnect-url) and [**Yomitan API URL**](../reference/settings.md#yomitan-api-url) to the `https://<machine>.<tailnet>.ts.net:8765` and `:19633` URLs printed by `tailscale serve`.
4. Configure Tailscale on your PC to run in unattended mode so it keeps serving automatically on startup. Keep in mind that **Anki** must still be open for AnkiConnect and your **desktop browser** must be running for `yomitan-api`.

:::note
Connecting directly without a tool like Tailscale (for example over a local LAN IP) requires extra setup, won't work remotely without port forwarding, and may be blocked by browser mixed-content rules since the asbplayer website is hosted over HTTPS.
:::

## Android {#android}

Browser extensions and AnkiConnect Android are specific to Android devices.

### Extension {#extension}

:::warning
**Many features are missing**: the **side panel**, **screenshots**, and the **WebSocket interface**. See the [compatibility](../compatibility.md#browsers-and-features) section for a table of supported and unsupported features on each browser.
:::

As with the website, the primary way to interact with the asbplayer extension is through the **Overlay UI**. The side panel is missing, so instead **subtitles are loaded by selecting the asbplayer button from the browser's extension menu**. Using a (Bluetooth) keyboard is not necessary but can be very useful for those who prefer to use the [keyboard shortcuts](../reference/settings.md#keyboard-shortcuts) with the extension.

Below are Android browsers where asbplayer can be installed.

#### Firefox for Android {#firefox-for-android}

Install asbplayer from the <a href={project.extension.firefoxAndroid.storeUrl}>AMO page</a>. Firefox for Android suffers from the same limitations as Firefox - it's not possible to record audio from DRM-protected streams.

#### Edge Canary {#edge-canary}

Edge Canary is another Chromium-based mobile browser that can run extensions. As of this writing, asbplayer on Edge Canary does not support audio recording.
To install asbplayer on Edge Canary:

1. Download the asbplayer `crx` file from the <a href={`${project.urls.repo}/releases/latest`}>releases page</a>.
2. If not already, enable developer mode from the Edge Canary settings by going to "about Microsoft Edge" and tapping on the build version string several times.
3. From **Developer Options** tap **Extension install by crx** and select the `crx` file you just downloaded.

#### Kiwi Browser (discontinued) {#kiwi-browser-discontinued}

Kiwi Browser is a Chromium-based mobile browser that can run extensions. However, its development has been discontinued and the only way to install it is from the [GitHub page](https://github.com/kiwibrowser/src.next/releases). Once Kiwi Browser is installed, asbplayer can be installed from the Chrome <a href={project.extension.chrome.storeUrl}>web store</a>.

### Anki integration {#anki-integration}

Install [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) for local on-device Anki integration, or see [Connecting to AnkiConnect and Yomitan on a PC](#connecting-to-pc) if you prefer connecting to desktop Anki.
