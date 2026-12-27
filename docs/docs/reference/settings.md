---
sidebar_position: 1
---

import project from '@site/src/project';

import NoteAddIcon from '@site/src/components/NoteAddIcon';

# Settings {#settings}

## <a href={new URL('?view=settings#anki-settings', project.urls.app).href}>Anki</a> {#anki}

### AnkiConnect URL {#ankiconnect-url}

URL to the AnkiConnect server running as on addon inside Anki.

### AnkiConnect API Key {#ankiconnect-api-key}

API key configured in AnkiConnect when API key protection is enabled.

### Refresh Anki Card Browser after updating cards {#refresh-anki-card-browser}

When enabled, refreshes the open Anki Card Browser after asbplayer updates a card so that its fields display their current values. This may bring the Card Browser window to the foreground. This setting is disabled by default.

### Deck {#deck}

Anki deck where cards are sent.

### Note Type {#note-type}

Anki note type to use for cards. A note type defines a "model" and a "view" for the cards. More specifically, a set of card fields, and an HTML template that determines how to render those fields on the card's front and back.

### Card Fields {#card-fields}

Each card field setting determines what content gets mapped to which field of the configured note type. The **field label** - Sentence, Definition, Word, Image, Audio, or URL - is the **content** - and the **field value** is the **field inside the note type**.

Fields will appear in the **Anki Export Dialog** in the order that they appear in the settings. The order can be changed using the **⋮ menu** → **Move Down** or **Move Up**.

| Field                 | Content                                            |
| --------------------- | -------------------------------------------------- |
| Sentence (all tracks) | All subtitles at the mined timestamp               |
| Definition            | The user-provided word definition                  |
| Word                  | The user-provided word                             |
| Audio                 | Audio recorded from video source                   |
| Image                 | Screenshot of video source                         |
| Source                | Subtitle file or video name and timestamp          |
| URL                   | Current URL if card was mined from streaming video |
| Subtitle Track 1      | Subtitles from track 1 at the mined timestamp      |
| Subtitle Track 2      | Subtitles from track 2 at the mined timestamp      |
| Subtitle Track 3      | Subtitles from track 3 at the mined timestamp      |
| Custom Fields         | User-provided values                               |

### Tags {#tags}

Default tags to supply with each card.

## <a href={new URL('?view=settings#mining-settings', project.urls.app).href}>Mining</a> {#mining}

### Mining button default action {#mining-button-default-action}

"Mining button" <NoteAddIcon/> refers to the leftmost button that appears in the **Overlay UI**, and the button that appears next to subtitles in the **Subtitle List**. This setting configures what those buttons do.

| Setting                 | Behavior                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Show Anki dialog        | Record target subtitle in mining history and show **Anki Export Dialog**                                                                                                                               |
| Update last card        | Record target subtitle in mining history and update the last card in the configured deck with all asbplayer-provided context - all fields except the user-provided definition, word, and custom fields |
| Show update card dialog | Record target subtitle in mining history and show the dialog for updating the last card with asbplayer-provided context                                                                                |
| Export card             | Record target subtitle in mining history and export a card _only_ with asbplayer-provided context - all fields except the user-provided definition, word, and custom fields                            |
| None                    | Record target subtitle in mining history                                                                                                                                                               |

### Post-mining playback state {#post-mining-playback-state}

Configures the desired playback state after triggering a mining action.

| Setting                                 | Behavior                                                               |
| --------------------------------------- | ---------------------------------------------------------------------- |
| Keep previous state (as before mining)  | Restores the playback state from before mining started (default)       |
| Always play                             | Resumes playback after mining finishes                                 |
| Always pause                            | Keeps playback paused after mining finishes                            |

### Copy mined subtitles to clipboard {#copy-mined-subtitles-to-clipboard}

If enabled, copies the target subtitle to clipboard anytime mining action is triggered.

### Always use subtitle text for sentence field {#always-use-subtitle-text-for-sentence-field}

When enabled, fills the Sentence field with the mined subtitle text from all tracks, even if an external application supplies different sentence text. This is useful when [mining with Yomitan](../guides/one-click-mining.md).

### When updating last card, also update sentence for cards that have the same subtitle text {#update-sentence-for-cards-with-the-same-subtitle-text}

When enabled, the **Update last card** mining action also replaces the Sentence field and any configured Subtitle Track 1–3 fields on consecutively created notes whose existing sentence matches the exported sentence. The update tries to preserve each note's highlighting. Track fields without exported text are left unchanged. If a subtitle field shares an Anki field with a non-subtitle field, such as Definition, the sentence update leaves that field unchanged on earlier notes.

This setting copies the sentence selected for the current export. Enable [**Always use subtitle text for sentence field**](#always-use-subtitle-text-for-sentence-field) to use the full mined subtitle text. The [image/audio update](#update-all-cards-with-the-same-subtitle-text) is independent.

Matching uses the main Sentence field, ignores sentence markup, and accepts either sentence being contained in the other, so a note containing only the first line can match a full subtitle. The search includes notes added within the last two Anki days and stops at the first different or missing sentence. A sentence field and nonempty export sentence are required, including when updating track fields. This setting is disabled by default and does not affect updates to a specifically selected card.

### When updating last card, also update image/audio for cards that have the same subtitle text {#update-all-cards-with-the-same-subtitle-text}

When enabled, the **Update last card** mining action also updates the audio and image fields on consecutively created notes from the same subtitle line. Each preceding note keeps its word, definition, and custom fields. Its subtitle fields are unchanged unless the [sentence update](#update-sentence-for-cards-with-the-same-subtitle-text) is also enabled. Matching ignores sentence markup and allows the sentence to be part of the mined subtitle context.

The search includes notes added within the last two Anki days and stops at the first different or missing sentence. A sentence field must be configured, and the exported sentence must contain text, not just whitespace or markup. This setting is disabled by default and does not affect updates to a specifically selected card.

### Play audio while recording from local video {#play-audio-while-recording-from-local-video}

asbplayer uses the browser's built-in [MediaRecorder](https://developer.mozilla.org/ja/docs/Web/API/MediaRecorder) API to record audio from local video files. This setting configures whether sound should play during recording.

### Use FFmpeg to capture audio from local video {#use-ffmpeg-to-capture-audio-from-local-video}

When enabled, asbplayer extracts audio clips from supported local media containers directly with FFmpeg instead of recording in real time through the browser, falling back to browser recording for unsupported containers or codecs. This avoids real-time waiting and browser-specific recording glitches. FFmpeg is only downloaded on first use when triggered (and also automatically used when the browser does not support real-time recording).

### Re-encode audio as mp3 {#re-encode-audio-as-mp3}

Recorded audio is not encoded as an `mp3` by default. This setting will cause audio to be re-encoded as an `mp3`. In general there's no reason to turn this setting off, especially for users who want to review their cards on iOS.

### Normalize volume of recorded audio {#normalize-volume-of-recorded-audio}

Adjusts the volume of audio recorded from streaming video and local files so that cards mined from different sources sound about equally loud. For streaming video, this also evens out differences caused by the volume of the video player, but a muted video still produces silent audio. Disabled by default. Cards that have already been exported are not affected.

The volume is stored in the header of the recording, so normalizing doesn't reduce audio quality. If [re-encoding audio as mp3](#re-encode-audio-as-mp3) is enabled, the `mp3` is normalized as well.

When the browser records audio from a local file, the first preview in the Anki export dialog has the original volume because the audio is still being recorded. Playing it again uses the normalized volume. This doesn't apply to audio [captured with FFmpeg](#use-ffmpeg-to-capture-audio-from-local-video).

### Audio padding start {#audio-padding-start}

How many milliseconds **before** the target subtitle to start recording audio.

### Audio padding end {#audio-padding-end}

How many milliseconds **after** the target subtitle to stop recording audio.

### Image capture format (website only) {#image-capture-format}

Specifies the image capture format for mined cards. Only available on the website for local video files where the only additional option is "video clip."

### Max capture width/height {#max-capture-dimensions}

Max width/height in pixels of screenshots. `0` means "no limit."

### Trim black bars from screenshots {#trim-black-bars-from-screenshots}

When enabled, trims black bars due to letterboxing from screenshots.

### Clip trim start/end {#clip-trim-start-end}

Specifies how much time to trim off the start and end of a subtitle's time interval when determining the default time interval for the video clip. Only available when the video clip image capture format is selected.

### Max clip length {#max-clip-length}

Specifies the max video clip length. Only available when video clip image capture format is selected.

### Screenshot capture delay {#screenshot-capture-delay}

How long to wait after the target subtitle appears before taking the screenshot.

### Surrounding subtitles count radius {#surrounding-subtitles-count-radius}

At the bottom of **Anki Export Dialog** there's a slider which can be used to adjust the selected time interval. The slider includes surrounding subtitles as additional context. This setting controls limits the number of those surrounding subtitles.

### Surrounding subtitles time radius {#surrounding-subtitles-time-radius}

At the bottom of **Anki Export Dialog** there's a slider which can be used to adjust the selected time interval. The slider includes surrounding subtitles as additional context. This setting controls the size of the allowed time interval around the target subtitle, for those surrounding subtitles.

## <a href={new URL('?view=settings#subtitle-appearance', project.urls.app).href}>Subtitle appearance</a> {#subtitle-appearance}

### Subtitle track {#subtitle-appearance-track}

asbplayer can load multiple subtitle tracks simultaneously. This dropdown selects the track(s) to which the settings below will apply. The default selection is "All." Modifying any appearance setting with "All" selected, modifies that setting for all tracks simultaneously. When you configure a track-specific value for a setting, that setting disappears from the "All" page.

### Subtitle preview {#subtitle-preview}

Preview and edit the subtitle text used to show the effect of the appearance settings.

### Styling {#styling}

| Setting                           | Description                                                                          | CSS property                |
| --------------------------------- | ------------------------------------------------------------------------------------ | --------------------------- |
| Subtitle color                    | Color                                                                                | `color`                     |
| Subtitle size                     | Size in `px`                                                                         | `font-size`                 |
| Subtitle font thickness           | Font thickness                                                                       | `font-weight`               |
| Subtitle outline color            | Color of the stroke                                                                  | `-webkit-text-stroke-color` |
| Subtitle outline thickness        | Thickness of the stroke                                                              | `-webkit-text-stroke-width` |
| Subtitle shadow color             | Color of the shadow                                                                  | `text-shadow`               |
| Subtitle shadow thickness         | Thickness of the shadow                                                              | `text-shadow`               |
| Subtitle background color         | Background color                                                                     | `background-color`          |
| Subtitle background opacity       | Background opacity                                                                   | `background`                |
| Subtitle font family              | Font. A dropdown of available fonts appears when local font access is granted.       | `font-family`               |
| CSS:\<style key\>                 | String value of any custom CSS property added using the **Add Custom CSS** dropdown. | Custom property             |
| Subtitle blur                     | Applies a blur effect to subtitles. Unblurs on hover.                                | `filter:blur(...)`          |
| Image-based subtitle scale factor | Scales image-based subtitles.                                                        | —                           |

### Layout {#layout}

| Setting                              | Description                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| Subtitle alignment                   | Whether to place subtitles at the top or bottom of the video element.        |
| Subtitle position offset from bottom | Distance from the bottom of the video element of all bottom subtitle tracks. |
| Subtitle position offset from top    | Distance from the top of the video element of all top subtitle tracks.       |
| Subtitles width                      | Width of subtitle container, in `%` or pixels.                               |

## <a href={new URL('?view=settings#keyboard-shortcuts', project.urls.app).href}>Keyboard shortcuts</a> {#keyboard-shortcuts}

Keyboard shortcuts can be used to access most of asbplayer's features.

### <a href={new URL('?view=settings#subtitle-appearance', project.urls.app).href}>Subtitles</a> keyboard shortcuts {#subtitles-keyboard-shortcuts}

| Behavior                             | Default shortcut |
| ------------------------------------ | ---------------- |
| Select subtitle tracks to load.      | Ctrl + Shift + F |
| Toggle subtitles                     | ↓                |
| Toggle subtitle track 1 in video     | 1                |
| Toggle subtitle track 2 in video     | 2                |
| Toggle subtitle track 3 in video     | 3                |
| Toggle subtitle track 1 in asbplayer | W + 1            |
| Toggle subtitle track 2 in asbplayer | W + 2            |
| Toggle subtitle track 3 in asbplayer | W + 3            |
| Unblur subtitle track 1 in asbplayer | B + 1            |
| Unblur subtitle track 2 in asbplayer | B + 2            |
| Unblur subtitle track 3 in asbplayer | B + 3            |
| Move bottom subtitles up             |                  |
| Move bottom subtitles down           |                  |
| Move top subtitles up                |                  |
| Move top subtitles down              |                  |
| Copy current subtitle               |                  |

### <a href={new URL('?view=settings#mining-settings', project.urls.app).href}>Mining</a> keyboard shortcuts {#mining-keyboard-shortcuts}

| Behavior                                                                             | Default shortcut           |
| ------------------------------------------------------------------------------------ | -------------------------- |
| Mine current subtitle                                                                | Ctrl + Shift + Z (website) |
| Mine current subtitle and open Anki dialog                                           | Ctrl + Shift + X           |
| Update last-created Anki card with asbplayer-captured screenshot, audio, etc.        | Ctrl + Shift + U           |
| Export card to Anki, bypassing dialog.                                               |                            |
| Manually take screenshot, overriding the one that is automatically taken when mining | Ctrl + Shift + V (website) |
| Manually start/stop audio recording, even when a subtitle file is loaded.            | Ctrl + Shift + R (website) |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>Playback</a> keyboard shortcuts {#playback-keyboard-shortcuts}

| Behavior                        | Default shortcut |
| ------------------------------- | ---------------- |
| Toggle side panel               | \`               |
| Play/pause                      | Space            |
| Toggle auto-pause               | Shift + P        |
| Toggle condensed playback       | Shift + O        |
| Toggle fast forward playback    | Shift + F        |
| Toggle repeat mode              | Shift + R        |
| Toggle when subtitles are shown |                  |
| Cycle auto-pause resume mode    |                  |
| Cycle through recipes forward   |                  |
| Cycle through recipes backward  |                  |
| Toggle recipe 1                 |                  |
| Toggle recipe 2                 |                  |
| Toggle recipe 3                 |                  |
| Toggle recipe 4                 |                  |
| Toggle recipe 5                 |                  |
| Toggle recipe 6                 |                  |
| Toggle recipe 7                 |                  |
| Toggle recipe 8                 |                  |
| Toggle recipe 9                 |                  |
| Toggle recipe 10                |                  |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>Seek</a> keyboard shortcuts {#seek-keyboard-shortcuts}

| Behavior                                                                  | Default shortcut |
| ------------------------------------------------------------------------- | ---------------- |
| Seek backward (default 3 seconds, [configurable](#seek-interval-seconds)) | A                |
| Seek forward (default 3 seconds, [configurable](#seek-interval-seconds))  | D                |
| Seek to previous subtitle                                                 | ←                |
| Seek to next subtitle                                                     | →                |
| Seek to beginning of current/previous subtitle                            | ↑                |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>Playback rate</a> keyboard shortcuts {#playback-rate-keyboard-shortcuts}

| Behavior               | Default shortcut |
| ---------------------- | ---------------- |
| Increase playback rate | Ctrl + Shift + ] |
| Decrease playback rate | Ctrl + Shift + [ |

### <a href={new URL('?view=settings#playback', project.urls.app).href}>Subtitle offset</a> keyboard shortcuts {#subtitle-offset-keyboard-shortcuts}

| Behavior                                                                 | Default shortcut |
| ------------------------------------------------------------------------ | ---------------- |
| Adjust subtitle offset so that previous subtitle is at current timestamp | Ctrl + ←         |
| Adjust subtitle offset so that next subtitle is at current timestamp     | Ctrl + →         |
| Adjust subtitle offset by +100ms                                         | Ctrl + Shift + ← |
| Adjust subtitle offset by -100ms                                         | Ctrl + Shift + → |
| Reset subtitle offset                                                    | Ctrl + Shift + ↓ |

### <a href={new URL('?view=settings#annotation', project.urls.app).href}>Annotation</a> keyboard shortcuts {#annotation-keyboard-shortcuts}

| Behavior                          | Default shortcut |
| --------------------------------- | ---------------- |
| Open statistics                   | Q + S            |
| Jump to next word                 | Q + E            |
| Jump to previous word             | Q + W            |
| Mark hovered word as Mature       | Q + 5            |
| Jump to next Mature word          |                  |
| Jump to previous Mature word      |                  |
| Mark hovered word as Young        | Q + 4            |
| Jump to next Young word           |                  |
| Jump to previous Young word       |                  |
| Mark hovered word as Graduated    | Q + 3            |
| Jump to next Graduated word       |                  |
| Jump to previous Graduated word   |                  |
| Mark hovered word as Learning     | Q + 2            |
| Jump to next Learning word        |                  |
| Jump to previous Learning word    |                  |
| Mark hovered word as Unknown      | Q + 1            |
| Jump to next Unknown word         |                  |
| Jump to previous Unknown word     |                  |
| Mark hovered word as Uncollected  | Q + 0            |
| Jump to next Uncollected word     |                  |
| Jump to previous Uncollected word |                  |
| Toggle hovered word as Ignored    | Q + I            |
| Jump to next Ignored word         |                  |
| Jump to previous Ignored word     |                  |

### Seek interval (seconds) {#seek-interval-seconds}

Controls the interval used by the [Seek keyboard shortcuts](#seek-keyboard-shortcuts).

### Always play after invoking 'Seek to beginning of current/previous subtitle' {#always-play-on-subtitle-seek}

Instead of retaining the current playback state, always play when using the [Seek keyboard shortcut](#seek-keyboard-shortcuts) that seeks to the beginning of the current/previous subtitle. Saves a keypress.

### Playback speed adjust step {#playback-speed-adjust-step}

Increment to use when using the "increase/decrease playback rate" [keyboard shortcuts](#playback-rate-keyboard-shortcuts).

### Extension shortcuts {#extension-shortcuts}

When the browser extension is installed, some mining shortcuts (e.g. mine current subtitle, mine current subtitle and open Anki dialog) are implemented as browser commands rather than vanilla key event listeners, and can only be edited in the browser's extension shortcuts editor.

- Chrome: `chrome://extensions/shortcuts`
- Firefox: `about:addons` → `Manage Extension Shortcuts`

## <a href={new URL('?view=settings#annotation', project.urls.app).href}>Annotation</a> {#annotation}

### Word Browser {#word-browser}

:::info
Only local words can be edited/deleted, external sources are read-only and can only update through [syncing](#re-build-anki-word-database).
:::

Opens the Word Browser, where you can view and manage all words in your local word database and Anki-synced word database.

:::tip
You can lookup words in any script of the language (e.g romaji/hiragana/katakana/kanji for Japanese).

There are also some other common QOL substitutions, such as `e -> é` or `ss -> ß` done automatically.
:::

### Import Words {#import-words}

Imports words into asbplayer's **local word database**.

Imported words are considered local and take priority over the external sources when determining word status.

The import dialog supports pasting arbitrary text (asbplayer will tokenize it) and importing previously-exported files.

:::tip
With [**Enable word collection from subtitles**](#enable-word-collection-from-subtitles) enabled, you can hover over words and use the [Annotation keyboard shortcuts](#annotation-keyboard-shortcuts) to change their status locally.
:::

### Export Words {#export-words}

Exports your local word database so it can be backed up, moved to another device, or shared between the website and extension.

### Re-Build Anki word database {#re-build-anki-word-database}

Builds (or rebuilds) the local cache of word-status information sourced from Anki.

:::tip
The cache is also updated automatically during playback when a track is enabled and Anki is connectable.

This button is disabled unless your annotation settings [benefit from Anki integration](../common-issues.md#enable-or-disable-annotation-for-a-track).

To clear the Anki word database entries for a track, [follow these steps](../common-issues.md#clear-anki-word-database).
:::

### Re-Build WaniKani word database {#re-build-wanikani-word-database}

Builds (or rebuilds) the local cache of vocabulary information sourced from WaniKani.

:::tip
The cache is also updated automatically during playback when a track is enabled and a token is configured.

This button is disabled unless your annotation settings [benefit from WaniKani integration](../common-issues.md#enable-or-disable-annotation-for-a-track).

To clear the WaniKani word database entries for a track, [follow these steps](../common-issues.md#clear-wanikani-word-database).
:::

### Subtitle track {#annotation-track}

Selects which subtitle track these annotation settings apply to.

### Colorize subtitles based on known words {#colorize-subtitles-based-on-known-words}

Enables word-status styling (uncollected/unknown/learning/etc.). Styling uses the configured [**Word color style**](#word-color-style) and [**Word status colors**](#word-status-colors).

### Enable word collection from subtitles {#enable-word-collection-from-subtitles}

Enables marking word statuses and toggling **Ignored** on the selected track. Use the [Annotation keyboard shortcuts](#annotation-keyboard-shortcuts) on a hovered or keyboard-selected word, or tap a word and open the tag menu on [mobile](../guides/mobile.md#mobile-overlay). The track needs a working [Yomitan connection](../guides/annotation.md#setup). It is always on while [**Colorize subtitles based on known words**](#colorize-subtitles-based-on-known-words) is on.

With coloring off, a label above the word shows the change once it is saved, such as **Unknown → Learning**.

:::info
Keyboard shortcuts need the player to have focus. If they do nothing, click the player to focus it. Shortcuts work for either the video or the subtitle list (but not both at the same time), depending on where the focus is. [**Highlight words on hover**](#highlight-words-on-hover) shows which word a shortcut applies to.
:::

### Generate statistics automatically {#generate-statistics-automatically}

Automatically generate statistics for the current media upon load. This will also enable the statistics overlay. The [Open statistics keyboard shortcut](#annotation-keyboard-shortcuts) is in the Annotation group.

### Display word readings {#display-word-readings}

:::tip
When a selection contains only asbplayer subtitle content and includes base text, copying omits the annotations. If you select only annotations, such as a reading, frequency rank, or definition, the browser copies them normally.
:::

Shows readings (e.g. furigana) above words based on the word status and states.

### Display word frequency {#display-word-frequency}

Shows a rank-based frequency value below words (when available) based on status and states. This is useful for prioritizing which words are worth spending time learning.

:::tip
Frequency information requires at least one rank-based frequency dictionary to be available in your Yomitan instance. If a frequency dictionary doesn't declare its mode, asbplayer will try to infer whether it is rank-based and use it accordingly.

If multiple frequency numbers are available for a word, the lowest (most frequent) number is used.
:::

### Display pitch accent (Japanese) {#display-pitch-accent-japanese}

:::note
Too see the pitch accent on furigana, it must be enabled via [**Display word readings**](#display-word-readings).
:::

Shows pitch accent on furigana or the kana itself based on status and states.

:::info
The attaching particle's pitch accent following a word is determined by the pitch accent of the word, if the data is available.

Typically only kanji would receive furigana readings but with this feature enabled all characters in a word will receive furigana readings if at least one character is kanji. This makes it easier to reading the pitch accent for compound words.
:::

### Display word definitions {#display-word-definitions}

:::tip
When a selection contains only asbplayer subtitle content and includes base text, copying omits the annotations. If you select only annotations, such as a reading, frequency rank, or definition, the browser copies them normally.
:::

Controls whether short definitions or explanations are displayed for each word based on the word status and states.

### Word field search strategy {#word-field-search-strategy}

Controls how asbplayer matches a subtitle word against your known words.

- **Exact form collected**: the field must contain the exact surface form from the subtitle (running -> running).
- **Lemma form collected**: you must have the lemma/base form collected (running -> run).
- **Lemma or exact form collected**: treat the word as collected if either lemma or exact form matches (any of the above).
- **Any form collected**: treat the word as collected if any related form matches (running -> run, ran, runs, etc.).

When **Lemma form collected**, **Lemma or exact form collected**, or **Any form collected** is selected, [**Match across language scripts**](#match-across-language-scripts) controls whether lemma-based matching may cross between different scripts for a language (e.g Kanji, Hiragana, Katakana).

### Card choice priority {#card-choice-priority}

If multiple Anki cards match a word, this controls which card is used to determine the word's status:

- **Field contains exact form** (fallback to best known card if multiple)
- **Field contains lemma** (fallback to best known card if multiple)
- **Best known card**
- **Least known card**

### Sentence field search strategy {#sentence-field-search-strategy}

Controls how asbplayer searches your configured [**Anki sentence fields**](#anki-sentence-fields), it has the same options as [**Word field search strategy**](#word-field-search-strategy).

When **Lemma form collected**, **Lemma or exact form collected**, or **Any form collected** is selected, [**Match across language scripts**](#match-across-language-scripts) controls whether lemma-based matching may cross between different scripts for a language (e.g Kanji, Hiragana, Katakana).

:::tip
Since sentences will contain multiple words thus diluting the relevance of the card state to any individual word, it's best to keep this as **Exact form collected** unless you only have sentence cards.
:::

### Match across language scripts {#match-across-language-scripts}

Controls whether lemma-based matching may cross between different scripts for a language (e.g Kanji, Hiragana, Katakana).

```
if true:
  - Kana subtitles can match kanji in collection, could be homophones but text processing can't handle it so we allow it.
  - Kanji subtitles only match with kanji in collection, prevents kana collected matches all kanji homophones.
if false:
  - Never match across scripts, downside is if kanji is collected kana will need to be collected too.
  - Essentially a strict mode where the you need to collect all script forms of a word.
```

### Yomitan API URL {#yomitan-api-url}

The URL for the Yomitan API endpoint. If the URL is unreachable or invalid, asbplayer will show an error.

:::tip
You will need a configured [Yomitan](https://yomitan.wiki/) instance and the [yomitan-api](https://github.com/yomidevs/yomitan-api).
:::

### Yomitan parser {#yomitan-parser}

Selects which Yomitan parser to use for tokenizing subtitle text:

- **Scanning Parser (All languages)**: Yomitan's internal parser that matches the longest words from your dictionaries.
- **MeCab (Japanese)**: Uses MeCab to parse Japanese text. Requires Yomitan to be configured with MeCab support, preferably with at least one UniDic dictionary.

### Max word length {#max-word-length}

:::info
This setting only applies to the Scanning Parser.
:::

Limits the maximum word length that asbplayer will try to scan/tokenize for annotation.

:::tip
Setting this too low will miss longer words, setting it too high may cause performance issues.
:::

### Anki decks (optional) {#anki-decks}

Restricts Anki searches to the selected decks. If left empty, asbplayer searches across all decks.

### Anki word fields {#anki-word-fields}

Anki note fields that contain _only_ the target word. This is the recommended way to source known-status information from Anki.

### Anki sentence fields {#anki-sentence-fields}

Anki note fields that contain a sentence (commonly used for sentence decks). This will be used as a fallback if there are no cards with the target word in [**Anki word fields**](#anki-word-fields).

### Mature Anki stability/interval (days) {#mature-anki-stability-interval}

Controls the cutoff (in days) for treating an Anki card as **Mature** versus lower maturity statuses.

- **Uncollected**: not found in Anki.
- **Unknown**: found in Anki with `is:new`.
- **Learning**: found in Anki with `is:learn`.
- **Graduated**: found in Anki with `-is:new -is:learn prop:s<{ceil(cutoff / 2)}`.
- **Young**: found in Anki with `-is:new -is:learn prop:s>=${ceil(cutoff / 2)} prop:s<${cutoff}`.
- **Mature**: found in Anki with `-is:new -is:learn prop:s>=${cutoff}`.

:::tip
If a card has its FSRS stability available (last review of the card was with FSRS enabled), it will be used instead of the interval.

For more information on word statuses, see [**Word status colors**](#word-status-colors).
:::

### Treat suspended Anki cards as {#treat-suspended-anki-cards-as}

Controls how **suspended** cards are treated when building word status from Anki:

- **Normal**: use Anki status as-is.
- Or choose a specific word status (e.g. **Mature**, **Unknown**, etc.) to force suspended cards to be treated as that status.

:::tip
If only some of the cards for a word are suspended, the suspended cards will be filtered out and the word status will be based on the unsuspended cards.

For more information on word statuses, see [**Word status colors**](#word-status-colors).
:::

### WaniKani API token {#wanikani-api-token}

Use the WaniKani API token to sync your known words from WaniKani. For setup, follow the instructions in the [annotations guide](../guides/annotation.md#setup).

For asbplayer, we only use the `vocabulary` and `kana_vocabulary` subject types to determine known words. Statuses are determined based on the SRS stage based on the configured [spaced repetition system](https://docs.api.wanikani.com/20170710/#spaced-repetition-system) for that subject. WaniKani statuses are determined as follows:

- **Uncollected**: not found in WaniKani.
- **Unknown**: found in WaniKani with an SRS stage below `Starting stage`.
- **Learning**: found in WaniKani with an SRS stage at or above `Starting stage` and below `Passing stage`.
- **Graduated**: found in WaniKani with an SRS stage in the lower half of the stages between `Passing stage` and `Burning stage`.
- **Young**: found in WaniKani with an SRS stage in the upper half of the stages between `Passing stage` and `Burning stage`.
- **Mature**: found in WaniKani with an SRS stage at or above `Burning stage`.

:::tip
For more information on word statuses, see [**Word status colors**](#word-status-colors).
:::

### Word color style {#word-color-style}

Controls how status colors are applied to words for [**Colorize subtitles based on known words**](#colorize-subtitles-based-on-known-words):

- **Text**: color of the word is changed.
- **Background**: color behind the word is changed.
- **Underline**: underline the word with the status color.
- **Overline**: overline the word with the status color.
- **Outline**: outline the word with the status color.

:::tip
When using **Outline**, you may need to set [**Subtitle outline thickness**](#subtitle-appearance-track) to `0` for the best results.
:::

### Thickness {#thickness}

Controls the thickness (in pixels) of **Underline**, **Overline**, and **Outline** styling.

### Highlight words on hover {#highlight-words-on-hover}

Highlights the word under your pointer while the video or subtitle list has focus. This shows how Yomitan splits the subtitle into words.

### Only display word color on hover {#only-display-word-color-on-hover}

:::note
This setting only applies if [**Colorize subtitles based on known words**](#colorize-subtitles-based-on-known-words) is enabled.
:::

Choose separately for video and subtitle list:

- **Disabled** displays word colors normally.
- **Enabled** reveals them throughout the cue on hover.
- **Per word** reveals them only for the hovered or keyboard-selected word.

Existing annotation eligibility rules still apply.

### Only display word reading on hover {#only-display-word-reading-on-hover}

:::note
This setting only applies if [**Display word readings**](#display-word-readings) is enabled.
:::

Choose separately for video and subtitle list:

- **Disabled** displays word readings normally.
- **Enabled** reveals them throughout the cue on hover.
- **Per word** reveals them only for the hovered or keyboard-selected word.

Existing annotation eligibility rules still apply.

### Only display word frequency on hover {#only-display-word-frequency-on-hover}

:::note
This setting only applies if [**Display word frequency**](#display-word-frequency) is enabled.
:::

Choose separately for video and subtitle list:

- **Disabled** displays word frequency normally.
- **Enabled** reveals it throughout the cue on hover.
- **Per word** reveals it only for the hovered or keyboard-selected word.

Existing annotation eligibility rules still apply.

### Only display word definitions on hover {#only-display-word-definitions-on-hover}

:::note
This setting only applies if [**Display word definitions**](#display-word-definitions) is enabled.
:::

Choose separately for video and subtitle list:

- **Disabled** displays word definitions normally.
- **Enabled** reveals them throughout the cue on hover.
- **Per word** reveals them only for the hovered or keyboard-selected word.

Existing annotation eligibility rules still apply.

### Only display pitch accent on hover {#only-display-pitch-accent-on-hover}

:::note
This setting only applies if [**Display pitch accent (Japanese)**](#display-pitch-accent-japanese) is enabled.
:::

Choose separately for video and subtitle list:

- **Disabled** displays pitch accent normally.
- **Enabled** reveals it throughout the cue on hover.
- **Per word** reveals it only for the hovered or keyboard-selected word.

Existing annotation eligibility rules still apply.

### Word reading size {#word-reading-size}

Controls the size of word readings (furigana) in em units (% of subtitle font size).

### Word frequency size {#word-frequency-size}

Controls the size of word frequency in em units (% of subtitle font size).

### Word definition size {#word-definition-size}

Controls the size of word definitions in em units (% of subtitle font size).

### Pitch accent size {#pitch-accent-size}

Controls the size of pitch accent in em units (% of subtitle font size).

### Word status colors {#word-status-colors}

Each status has a configurable color and transparency used by [**Word color style**](#word-color-style) which can be individually enabled or disabled.

- **Uncollected**: Word is not present in your asbplayer database.
- **Unknown**: Word is present but considered unknown.
- **Learning**: Word is currently learning.
- **Graduated**: Word has graduated from learning.
- **Young**: Word is known, but not yet mature.
- **Mature**: Word is fully known (mature).

:::tip
You can disable status stylings per your liking, e.g. disabling **Mature** to reduce clutter.

You can reuse colors (e.g. **Graduated** and **Young**) if you don't want to differentiate between certain statuses.

For how Anki Card statuses are determined, see [**Mature Anki stability/interval (days)**](#mature-anki-stability-interval).
For how WaniKani statuses are determined, see [**WaniKani API token**](#wanikani-api-token).
:::

## <a href={new URL('?view=settings#playback', project.urls.app).href}>Playback</a> {#playback}

### Subtitle tracks affected by playback modes and keyboard shortcuts {#playback-subtitle-tracks}

Specifies which tracks will be considered when using the [Subtitles](#subtitles-keyboard-shortcuts) and [Seek](#seek-keyboard-shortcuts) keyboard shortcuts, or when using playback modes. For example, when condensed mode is enabled, blank space to be automatically skipped, is considered to be any part of the timeline without subtitles in the tracks specified by this option.

### Auto-pause when mousing over subtitles {#auto-pause-when-mousing-over-subtitles}

Auto-pause behavior when mousing over subtitles. "Enabled with auto-resume" means that playback will automatically resume when mousing off of subtitles.

### Playback modes {#playback-modes}

Playback modes can be toggled with the [Playback keyboard shortcuts](#playback-keyboard-shortcuts).

### Playback rate {#playback-rate}

Controls the normal media playback speed, including the speed used inside subtitles while fast-forward is enabled. New playback always starts at this rate. Use the [Playback rate keyboard shortcuts](#playback-rate-keyboard-shortcuts) to adjust it while watching.

### Show playback rate notification {#show-playback-rate-notification}

Shows a notification when the playback rate changes outside fast-forward playback.

### Auto-pause preference {#auto-pause-preference}

When auto-pause is enabled, whether to auto-pause at the start, end, or both edges of subtitles. When both edges and repeat are enabled, repeats pauses at the end before repeating, but the start pause is skipped to prevent double pausing.

### Repeat count preference {#repeat-count-preference}

Controls how many times each subtitle repeats before playback continues. A value of `0` repeats indefinitely.

### Repeats before showing subtitles {#repeats-before-showing-subtitles}

Suppress subtitles in a repeating segment until it has repeated this many times. `0` adds no suppression, `1` removes suppression from the first repeat.

### Subtitle trigger start and end offsets {#subtitle-trigger-start-and-end-offsets}

Offsets the subtitle start and end triggers used by auto-pause and repeat in milliseconds. These offsets are applied after the global subtitle offset. Start and end offsets can be configured independently; positive values trigger playback effects later, while negative values trigger them earlier. Each shifted edge is limited by the media and neighboring subtitle-event boundaries. If the shifted start and end cross, their chronological roles are swapped.

### Fast-forward minimum skip interval {#fast-forward-minimum-skip-interval}

Fast-forward for the full gap between subtitles when the gap is at least this long. Shorter gaps stay at the normal playback rate.

### Fast-forward playback rate {#fast-forward-playback-rate}

How fast to fast-forward when fast-forward mode is enabled.

### Condensed playback minimum skip interval {#condensed-playback-minimum-skip-interval}

When condensed playback is enabled, skip to the next subtitle only if the next subtitle is at least this amount of time away.

### Subtitle gap trigger start and end offsets {#subtitle-gap-trigger-start-and-end-offsets}

Offsets the subtitle gap triggers used by fast-forward and condensed playback. The gap start offset is non-negative and moves the trigger later from the moment the subtitle ends; the gap end offset is non-positive and moves the trigger earlier from the moment before the next subtitle. Each gap is limited by the media and neighboring subtitle-event boundaries.

### Auto-pause resume mode {#auto-pause-resume-mode}

Controls how an automatic pause finishes.

- **Manual**: Playback stays paused until you resume it.

- **Fixed**: Every automatic pause lasts for the same configured time.
  - Controls [Fixed pause duration](#fixed-pause-duration) and [Resume delay after auto-pause](#resume-delay-after-auto-pause).

- **Subtitle length**: The pause duration is calculated from the subtitle's character count. Only subtitles on seekable tracks are counted, so a translation track loaded alongside the target language does not inflate the pause.
  - Controls [Minimum pause duration](#minimum-pause-duration), [Maximum pause duration](#maximum-pause-duration), [Pause time per character](#pause-time-per-character), and [Resume delay after auto-pause](#resume-delay-after-auto-pause).

### Fixed pause duration {#fixed-pause-duration}

The amount of time an automatic pause lasts in **Fixed** mode.

### Minimum pause duration {#minimum-pause-duration}

The shortest pause allowed in **Subtitle length** mode, regardless of the subtitle's character count.

### Maximum pause duration {#maximum-pause-duration}

The longest pause allowed in **Subtitle length** mode. A value of `0` means there is no upper limit. A nonzero maximum cannot be lower than the minimum pause duration.

### Pause time per character {#pause-time-per-character}

The number of milliseconds assigned to each character in **Subtitle length** mode. The character count multiplied by this value is clamped between the minimum and maximum pause durations.

### Resume delay after auto-pause {#resume-delay-after-auto-pause}

In **Fixed** and **Subtitle length** modes, an automatic pause runs in two phases: the subtitle is shown for the configured pause duration, then hidden while playback stays paused for the resume delay. This setting controls the length of that second phase.

### Show subtitles {#show-subtitles}

- **When due**: Subtitles appear while their timing is active.

- **While paused**: Subtitles appear only when they are due and playback is paused.

- **While manually paused**: Subtitles appear only when they are due and playback is manually paused.

## <a href={new URL('?view=settings#playback', project.urls.app).href}>Playback > Annotation</a> {#playback-annotation}

These settings use the word statuses, states, and frequencies from [Annotation](#annotation) for the selected subtitle track. The auto-pause, condensed, fast-forward, and repeat rules take effect while their playback modes are on. **No word filter** means no statuses or states are selected for that track. Rules apply per track: a seekable track without statuses or states selected for one of those modes keeps that mode's usual behavior, even when it plays alongside a track that has rules.

### Subtitle track {#playback-annotation-track}

Selects the subtitle track whose annotation playback settings you are editing. The selected track is shared with the Annotation tab.

### Select first matching word on pause {#select-first-matching-word-on-pause}

Selects the first word matching any chosen status or state whenever playback pauses, including manual pauses, and after seeking while paused. Leave the selection empty to disable this behavior. Selection happens in the video player, or in the subtitle player when no video is loaded or connected.

When an [annotation-based auto-pause rule](#auto-pause-subtitles-containing-these-words) causes the pause, its matching word is selected instead. This dropdown continues to control selection on manual pauses.

Each of the word rules below has its own status and state selection, word-count limit, and frequency limit. A word must have a selected status or state and satisfy both limits.

### Auto-pause subtitles containing these words {#auto-pause-subtitles-containing-these-words}

When auto-pause mode is on, pause only on subtitles containing a matching word and select the first matching word. This takes precedence over [**Select first matching word on pause**](#select-first-matching-word-on-pause) for automatic pauses; that dropdown still applies on manual pauses.

### Repeat subtitles containing these words {#repeat-subtitles-containing-these-words}

When repeat mode is on, repeat only subtitles containing a matching word.

### Play subtitles containing these words in condensed mode {#play-subtitles-containing-these-words-in-condensed-mode}

When condensed mode is on, keep subtitles containing a matching word in the condensed timeline. Skip through other subtitles.

### Play subtitles containing these words at normal speed in fast-forward mode {#play-subtitles-containing-these-words-at-normal-speed-in-fast-forward-mode}

When fast-forward mode is on, play subtitles containing a matching word at the normal playback rate. Fast-forward through other subtitles.

### Adjust fast-forward rate by comprehension {#adjust-fast-forward-rate-by-comprehension}

While fast-forward mode is on, use the sentence comprehension score to choose the rate within a subtitle.

At or below [**Minimum comprehension**](#minimum-comprehension), use the normal playback rate; at 100%, use the configured fast-forward rate. Rates between those points are interpolated.

Changing the speed in a comprehension-controlled subtitle changes the configured fast-forward rate, then recalculates the applied rate from comprehension. This also applies when comprehension keeps the subtitle at normal speed. Keyboard shortcuts and player speed controls use the same behavior; the normal rate is unchanged.

### Minimum comprehension {#minimum-comprehension}

Sets the percentage where acceleration starts (0–99%, default 60%).

### Show these words during playback {#show-these-words-during-playback}

Select the statuses and states whose words should remain visible.

### Hide the entire subtitle when at least this percentage of words would be hidden {#whole-subtitle-hidden-percentage}

Hide the whole subtitle when at least this percentage of its words would be hidden by the show rule. For example, at **80%**, if four words in a five-word subtitle would be hidden, the entire subtitle is hidden, including the one word selected to show. Punctuation and other non-letter characters do not count.

### Hide non-matching words individually {#hide-non-matching-words-individually}

When enabled, words that do not meet the show rule are hidden individually while the subtitle is below the whole-subtitle threshold. When disabled, the subtitle stays fully visible until the threshold is reached.

### Minimum words per selected category {#minimum-words-per-selected-category}

Each selected category (such as **Uncollected** or **Ignored**) is counted separately within a subtitle. If its count is below this limit, words in that category do not trigger the rule. `0` disables the limit.

### Maximum words per selected category {#maximum-words-per-selected-category}

Each selected category (such as **Uncollected** or **Ignored**) is counted separately within a subtitle. If its count exceeds this limit, words in that category do not trigger the rule. `0` disables the limit.

### Only when word frequency is at least {#only-when-word-frequency-is-at-least}

A matching word must have a frequency at or above this value. Missing frequency counts as `1`. `0` disables the limit.

### Only when word frequency is at most {#only-when-word-frequency-is-at-most}

A matching word must have a frequency at or below this value. Missing frequency counts as `1`. `0` disables the limit.

## <a href={new URL('?view=settings#streaming-video', project.urls.app).href}>Streaming video</a> (extension only) {#streaming-video}

Streaming video settings are available only when the browser extension is installed.

### When loading subtitles, also open subtitle list via the app in a separate tab {#open-subtitle-list-in-tab}

Anytime subtitles are loaded into a video element, opens the website, and syncs the loaded subtitles with the website in a separate tab.

### App URL {#app-url}

Determines where the extension fetches some configuration, and what URL to open when syncing subtitles to the website running in a separate tab. Essentially the website URL.

### Enable controls overlay {#enable-controls-overlay}

Display the overlay UI on video elements with loaded subtitles.

### Display subtitles {#display-subtitles}

Display loaded subtitles on video elements.

### Record audio when mining {#record-audio-when-mining}

When mining a subtitle, record the audio covered by the subtitle for inclusion in the flashcard.

### Take screenshot when mining {#take-screenshot-when-mining}

When mining a subtitle, take a screenshot for inclusion in the flashcard.

### Clean screenshot when mining {#clean-screenshot-when-mining}

When mining a subtitle and screenshots are enabled, keep the screenshot "clean" by removing any HTML elements on top of the video element before taking the screenshot.

### Crop screenshot when mining {#crop-screenshot-when-mining}

When mining a subtitle, crop the screenshot to the video element.

### Image capture format {#streaming-image-capture-format}

Specifies the image capture format for cards mined from streaming video. The additional option is "Animated WebP," which captures the video playing in the tab for the subtitle's time interval - including the audio padding - and saves it as an animated image, instead of a single screenshot.

Animated WebP is only used while [recording audio when mining](#record-audio-when-mining) is enabled, and otherwise a screenshot is taken as usual. It applies to every way of mining that records media, including manual recording started and stopped with the record keyboard shortcut, which captures everything up to the moment recording is stopped (up to 30 seconds). Only one recording can run at a time. Animated WebP is not available in Firefox, and videos protected by DRM can't be captured. The tab has to stay visible while the clip is being captured, since Chrome stops rendering hidden tabs.

### Animated image FPS {#animated-image-fps}

How many frames per second to capture for animated WebP images. Longer clips automatically use fewer frames to keep the card small. Only available when the Animated WebP image capture format is selected.

### Animated image quality {#animated-image-quality}

Quality of each frame of animated WebP images, from `0.1` to `1`. Higher is better looking but results in a larger file. Only available when the Animated WebP image capture format is selected.

### Allow subtitle file drag-and-drop {#allow-subtitle-file-drag-and-drop}

Allow subtitle files to be drag-and-dropped into video elements.

### Auto-load detected subtitles {#auto-load-detected-subtitles}

If subtitle auto-detection is supported on the current website, load them automatically. If multiple tracks are detected, load the track for the preferred language. The preferred language is the one that was last loaded with the "remember these track choices" box checked.

### Prompt when auto-loading detected subtitles fails {#prompt-on-subtitle-autoload-failure}

When automatic subtitle loading fails, prompt before trying to load detected subtitles.

## <a href={new URL('?view=settings#streaming-video', project.urls.app).href}>Streaming video > Pages</a> {#pages}

Settings for page-specific integrations like YouTube, Netflix, etc. asbplayer has pre-configured default settings for each page. The pages section allows those defaults to be modified, including additional hosts, path/hash regexes, preferred or ignored video CSS selectors, shadow root video search, blank `src` binding, treating video `src` changes as a new video, and auto-sync filters.

### Target language codes for machine translation (YouTube only) {#youtube-translation-languages}

Specifies which target languages to use for YouTube's machine translation. When languages are specified here, additional tracks for each target language appear in the subtitle track selector.

### All Other Sites {#all-other-sites}

Allows configuring sites that do not have a built-in integration by host (for example, `example.com` or `localhost:8080`). For each host, you can enable generic or aggressive subtitle detection, configure subtitle sync filters (path/hash regexes and auto-loading), and control video detection options such as shadow root search, blank `src` videos, treating `src` changes as a new video, and preferred or ignored video CSS selectors. Sites with a built-in integration always take precedence and are configured in their own entry outside of this section.

## <a href={new URL('?view=settings#misc-settings', project.urls.app).href}>Misc</a> {#misc}

### Import/export settings {#import-export-settings}

Imports or exports settings as a `json` file.

### Theme {#theme}

Display all asbplayer in a light or dark theme.

### Language {#language}

Language to display UI in.

Note: not all strings have been localized in every language that asbplayer supports. Unlocalized will be displayed in English. Feel free to help out with localization at the [Crowdin project](https://crowdin.com/project/asbplayer).

### Auto-maximize local video {#auto-maximize-local-video}

Automatically maximize the local video when the subtitle panel is opened.

### Show mining button in subtitle list {#show-mining-button-in-subtitle-list}

When enabled, shows a mining button next to each subtitle in the subtitle list.

### Subtitle list timestamps {#subtitle-list-timestamps}

Controls how timestamps are displayed in the subtitle list.

- **Hidden**: Not shown.
- **Start**: Shows subtitle's start timestamp only.
- **Start and end**: Shows both start and end timestamps of the subtitle.

### Remember subtitle offset {#remember-subtitle-offset}

When enabled, timing offset is "sticky." Subtitles are loaded with the last-used offset.

### Remember last playback rate {#remember-last-playback-rate}

Updates the playback rate setting when the rate is changed on a video. When disabled, playback still starts at the configured playback rate, but changes made while watching remain temporary.

### Remember last playback modes {#remember-last-playback-modes}

Restores the last enabled playback modes when loading playback again. When disabled, playback starts in normal mode.

### Auto-copy current subtitle to clipboard {#auto-copy-current-subtitle-to-clipboard}

Automatically copies subtitle to clipboard when it appears on screen. Useful for sending subtitles to apps that can monitor the clipboard.

### Subtitle tracks eligible for auto-copy {#subtitle-tracks-eligible-for-auto-copy}

Specifies which tracks will be auto-copied when the [Auto-copy current subtitle to clipboard](#auto-copy-current-subtitle-to-clipboard) setting is enabled.

### Show preview thumbnails {#show-preview-thumbnails}

Shows preview thumbnails in the subtitle list.

### Subtitle above thumbnail {#subtitle-above-thumbnail}

Shows the subtitle above the preview thumbnail in the subtitle list.

### Subtitle regex filter {#subtitle-regex-filter}

Substrings matched by this regex will be replaced by the value of [Subtitle regex filter text replacement](#subtitle-regex-filter-text-replacement)

### Subtitle regex filter text replacement {#subtitle-regex-filter-text-replacement}

Substrings matched by the regex above are replaced with the value of this setting. If left empty, matched substrings are simply removed.

### Subtitle HTML {#subtitle-html}

How to handle HTML that appears in subtitle files.

| Setting | Behavior                                                               |
| ------- | ---------------------------------------------------------------------- |
| Remove  | Strips HTML tags from subtitle text (default)                          |
| Render  | Renders HTML tags present in subtitle text                             |

### Detect and Display Ruby {#detect-and-display-ruby}

When enabled, asbplayer will automatically detect Netflix-style word readings and display them stylistically using `ruby` tags. Netflix-style readings frequently appear in Japanese subtitles and look like `花子（はなこ）` where a reading in parentheses follows a word.

### Enable WebSocket client {#enable-websocket-client}

Enables the WebSocket client. Allows asbplayer to be controlled using the WebSocket interface.

### WebSocket Server URL {#websocket-server-url}

The URL of the WebSocket server to connect to when enabling the WebSocket client. Usually this would be a locally-running instance of the [pre-packaged WebSocket server](../guides/web-socket-server.md).

### Mining history storage limit {#mining-history-storage-limit}

Limits the number of cards that can be saved in the mining history.

### Name of the tab {#name-of-the-tab}

The name to use for the app tab.

## Profiles {#profiles}

A settings profile is a completely different set of settings values. The active settings profile can be changed from the settings UI or from the **Load Subtitles** and **Anki Export** dialogs.
