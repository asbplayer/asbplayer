---
sidebar_position: 5
---

import project from '@site/src/project';

# Common issues {#common-issues}

## General {#general}

### Subtitles aren't showing up {#subtitles-arent-showing-up}

It's possible to hide the subtitles in asbplayer through a few ways:

- The [`Toggle subtitles`](./reference/settings.md#subtitles-keyboard-shortcuts) keyboard shortcut.
- The [`Toggle subtitle track X in video`](./reference/settings.md#subtitles-keyboard-shortcuts) keyboard shortcuts.
- The [`Show subtitles`](./reference/settings.md#show-subtitles) option in `Playback > Playback modes`

### asbplayer can't connect to Anki. It shows an error message e.g. 'Failed to fetch.' {#anki-connection-failed}

This can happen due to ad blockers:

- If you're using Brave, make sure asbplayer isn't being blocked by Shield.
- Check that your browser or an ad blocker isn't blocking the request. A good place to start is by opening your browser's developer console and looking for errors.

Misconfiguration:

- If using the website, make sure that asbplayer is allowed by AnkiConnect, as described [here](./getting-started/mining-subtitles.md).

Or bugs:

- As of this writing enabling experimental web platform features is known to cause this issue. Try disabling this flag from `chrome://flags`.
- On later versions of macOS, AnkiConnect will not respond when Anki is in the background ([Notes for MacOS Users](https://git.sr.ht/~foosoft/anki-connect#notes-for-macos-users)).

### When using the 'update last card' feature, the card does not update in Anki. {#card-not-updating}

Make sure Anki's card browser is closed when using "update last card." There is a [known issue](https://github.com/FooSoft/anki-connect/issues/82) with AnkiConnect where cards will not appear to update when the card browser is open.

### When loading a local file asbplayer either shows a black screen, or doesn't play audio. {#local-video-playback-issues}

Browsers have varying ability to decode certain video and audio formats. See the [compatibility section](./compatibility.md#browsers-and-media-formats).

### My popup dictionary extension (e.g. Yomitan) doesn't work on the side panel {#popup-dictionary-in-side-panel}

For security reasons, browsers do not allow extension scripts to be injected into other extension pages, so there is no fix for this. If you want to scan text with other extensions then you will need to do it from the subtitles displayed inside the video element, or from the subtitle list on the asbplayer website.

### asbplayer isn't detecting streaming video. {#asbplayer-isnt-detecting-streaming-video}

Make sure that in the extension details, the extension has access to all sites.

### Keyboard shortcuts aren't working. {#keyboard-shortcuts-arent-working}

Check the <a href={new URL('?view=settings#keyboard-shortcuts', project.urls.app).href}>keyboard shortcut settings</a> or the [keyboard shortcuts reference](./reference/settings.md#keyboard-shortcuts).

Also, if using the extension:

- Check `chrome://extensions/shortcuts` in Chrome, or `about:addons` → gear icon → `Manage Extension Shortcuts` in Firefox.
- Try refreshing the page and loading subtitles again.
- Try uninstalling and reinstalling the extension, and restarting your browser.
- Make sure the extension isn't installed twice.

### asbplayer isn't properly cropping screenshots from streaming video. {#screenshot-cropping-issues}

Make sure the browser zoom setting is at 100%. Cropping can be disabled altogether from the <a href={new URL('?view=settings#misc-settings', project.urls.app).href}>extension settings</a>.

### I'm having trouble creating cards using JP mining note. {#jp-mining-note-issues}

See this [issue](https://github.com/asbplayer/asbplayer/issues/220#issuecomment-1501124166).

### asbplayer keeps asking for permission to record audio {#repeated-audio-permission-prompts}

asbplayer is not currently compatible with the Volume Master extension. So you'll need to disable it.

### Audio recordings are garbled, scratchy, or spotty {#garbled-audio-recordings}

This is usually due to insufficient CPU. If you are on a laptop, make sure it's connected to a power source. In general make sure your CPU is not being throttled by battery-saving mode, etc.

### When I use a keyboard shortcut to open asbplayer for streaming video, nothing happens and the page becomes unresponsive. {#streaming-shortcut-unresponsive}

This can happen because `Experimental Web Platform features` is enabled in `chrome://flags`. Make sure it's disabled and try again.

## Annotation {#annotation}

### Enable or disable annotation for a track {#enable-or-disable-annotation-for-a-track}

Annotation is considered disabled if the following settings are set to these values:

- In [`Settings > Annotation`](./reference/settings.md#annotation):
  - [`Colorize subtitles based on known words`](./reference/settings.md#colorize-subtitles-based-on-known-words): **Off**
  - [`Enable word collection from subtitles`](./reference/settings.md#enable-word-collection-from-subtitles): **Off**
  - [`Generate statistics automatically`](./reference/settings.md#generate-statistics-automatically): **Off**
  - [`Display word readings`](./reference/settings.md#display-word-readings): _Nothing selected_ (empty value)
  - [`Display word frequency`](./reference/settings.md#display-word-frequency): _Nothing selected_ (empty value)
  - [`Display pitch accent (Japanese)`](./reference/settings.md#display-pitch-accent-japanese): _Nothing selected_ (empty value)
  - [`Display word definitions`](./reference/settings.md#display-word-definitions): _Nothing selected_ (empty value)
- In [`Settings > Playback > Annotation`](./reference/settings.md#playback-annotation):
  - [`Select first matching word on pause`](./reference/settings.md#select-first-matching-word-on-pause): Never
  - [`Auto-pause subtitles containing these words`](./reference/settings.md#auto-pause-subtitles-containing-these-words): No word filter
  - [`Play subtitles containing these words in condensed mode`](./reference/settings.md#play-subtitles-containing-these-words-in-condensed-mode): No word filter
  - [`Play subtitles containing these words at normal speed in fast-forward mode`](./reference/settings.md#play-subtitles-containing-these-words-at-normal-speed-in-fast-forward-mode): No word filter
  - [`Repeat subtitles containing these words`](./reference/settings.md#repeat-subtitles-containing-these-words): No word filter
  - [`Show these words during playback`](./reference/settings.md#show-these-words-during-playback): No word filter
  - [`Adjust fast-forward rate by comprehension`](./reference/settings.md#adjust-fast-forward-rate-by-comprehension): **Off**

To enable annotation for a track, set at least one of the above settings to a value other than the disabled value. Certain annotations may only show on hover if they are [configured to do so](./reference/settings.md#only-display-word-color-on-hover).

:::tip
The [`Re-build Anki word database`](./reference/settings.md#re-build-anki-word-database) and [`Re-build WaniKani word database`](./reference/settings.md#re-build-wanikani-word-database) buttons will be disabled unless the above settings have specific values that benefit from their integration.
:::

### Clear Anki word database {#clear-anki-word-database}

To clear the Anki word database entries for a track, set the [`Anki word fields`](./reference/settings.md#anki-word-fields) and [`Anki sentence fields`](./reference/settings.md#anki-sentence-fields) to empty values and use the [`Re-build Anki word database`](./reference/settings.md#re-build-anki-word-database) button. If the button is disabled, [follow these steps](#enable-or-disable-annotation-for-a-track) to enable annotation for the track first.

### Clear WaniKani word database {#clear-wanikani-word-database}

To clear the WaniKani word database entries for a track, set the [WaniKani API token](./reference/settings.md#wanikani-api-token) to an empty value and use the [`Re-build WaniKani word database`](./reference/settings.md#re-build-wanikani-word-database) button. If the button is disabled, [follow these steps](#enable-or-disable-annotation-for-a-track) to enable annotation for the track first.

### Delete locally tracked words {#delete-locally-tracked-words}

With [**Enable word collection from subtitles**](./reference/settings.md#enable-word-collection-from-subtitles) enabled, you can delete a locally tracked word by hovering over it and using the [Annotation keyboard shortcuts](./reference/settings.md#annotation-keyboard-shortcuts) to set its status to **Uncollected** and toggle **Ignored** if it was set.

To bulk delete locally tracked words, use the [`Word Browser`](./reference/settings.md#word-browser) to mark words as **Uncollected** and remove their states. You can also use the [`Import Words`](./reference/settings.md#import-words) feature.

### Everything is uncollected {#everything-is-uncollected}

If you accidentally enabled annotation, [follow these steps](#enable-or-disable-annotation-for-a-track) to disable it.

If word statuses never change from **Uncollected**:

- If you rely on local status, import words into the local word database or turn on [**Enable word collection from subtitles**](./reference/settings.md#enable-word-collection-from-subtitles) for the track and use the [Annotation keyboard shortcuts](./reference/settings.md#annotation-keyboard-shortcuts) to set statuses.
- If you rely on Anki for status, make sure Anki is running and your **AnkiConnect URL** is correct.
    - Configure [`Anki word fields`](./reference/settings.md#anki-word-fields) (recommended) and/or [`Anki sentence fields`](./reference/settings.md#anki-sentence-fields).
    - Run [`Re-build Anki word database`](./reference/settings.md#re-build-anki-word-database).
    - You do not need to keep Anki running after the database is built but keeping Anki open during playback will keep asbplayer in sync.
- If you rely on WaniKani for status, make sure your [`WaniKani API token`](./reference/settings.md#wanikani-api-token) is correct.
    - Run [`Re-build WaniKani word database`](./reference/settings.md#re-build-wanikani-word-database).
    - asbplayer will automatically sync with WaniKani during playback.

### Red strikethrough styling appears {#red-strikethrough-styling-appears}

If you accidentally enabled annotation, [follow these steps](#enable-or-disable-annotation-for-a-track) to disable it.

This indicates there was an error processing the subtitles, most likely due to an issue connecting to Yomitan. Check the browser console for error messages and seek support in the asbplayer Discord if you can’t resolve the issue.
