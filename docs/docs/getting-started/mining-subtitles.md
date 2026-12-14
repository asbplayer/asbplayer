---
sidebar_position: 2
---

import project, { ankiConnectUrl, appOrigin } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import SpotlightScreenshot from '@site/src/components/SpotlightScreenshot';
import miningPlayerSpotlight from '@site/src/generated/mining-player-spotlight.json';

# Mining subtitles {#mining-subtitles}

**Sentence mining** is the act of creating flashcards out of sentences. asbplayer allows you to create high-quality sentence flashcards by combining video, audio, and subtitles into a single card. asbplayer integrates with **Anki**, a popular flashcard application.

## Setup Anki {#setup-anki}

1. Install [Anki](https://apps.ankiweb.net/).
2. Add [AnkiConnect](https://ankiweb.net/shared/info/2055492159) to Anki.
3. If mining from video files, add <code>{appOrigin}</code> to the `webCorsOriginList` in AnkiConnect's settings:

   <CodeBlock language="json">{JSON.stringify({
     webCorsOriginList: ['http://localhost', appOrigin],
   }, null, 2)}</CodeBlock>

   :::warning
   AnkiConnect's settings use JSON format: each entry in `webCorsOriginList` except the last must end with a comma (`,`), and the last entry must not have a trailing comma.
   :::

4. Add a **Deck**.
5. Add a **Note Type**.
   We encourage you to create your own note type or use a pre-made one. But if you'd like to just get started follow the steps below to create a basic note type:
   1. Click Tools → Manage Note Types.
   2. Add a "Basic" note type.
   3. Configure **Fields**:
      - Sentence
      - Word
      - Definition
      - Image
      - Audio
      - Source
      - URL
   4. Configure **Card**:
      - Front:
        ```
        {{Sentence}}
        ```
      - Back:
        ```
        {{FrontSide}}
        <hr id=answer>
        {{Definition}}
        <p/>
        <div class="image">
        {{Image}}
        </div>
        <p/>
        {{Audio}}
        <p/>
        {{Source}}
        <p/>
        {{URL}}
        ```

## Configure asbplayer {#configure-asbplayer}

1. Open <a href={new URL('?view=settings', project.urls.app).href}>asbplayer's settings</a>.
2. Set [**AnkiConnect URL**](../reference/settings.md#ankiconnect-url) to match `webBindAddress` and `webBindPort` in AnkiConnect's config (defaults to <code>{ankiConnectUrl}</code>), and set [**AnkiConnect API Key**](../reference/settings.md#ankiconnect-api-key) if `apiKey` is configured.
3. Select the **Deck** and **Note Type** you just created.
4. For each of the **Sentence**, **Definition**, **Word**, **Audio**, **Image**, **Source**, and **URL** fields, select the corresponding field in the note type.

## Install a dictionary app {#install-a-dictionary-app}

asbplayer does not have a built-in dictionary. We recommend installing a dictionary app to make it easy to fill out the **Definition** field of cards. Below are a couple popular ones:

- [Yomitan](https://yomitan.wiki/) is a browser extension that allows you to lookup words by hovering over them. It was originally made for Japanese, but is beginning to support other languages as well.
- [VocabSieve](https://docs.freelanguagetools.org/) is a standalone language-learning app with support for European languages.

## Mine subtitles {#mine-subtitles}

1. [Load subtitles](./loading-subtitles.md) onto any video source.
2. Click the **Mine Subtitle** <NoteAddIcon /> button.

<div style={{ marginBottom: 24 }}>
    <SpotlightScreenshot
        src="/img/generated/mining-player.png"
        alt="The asbplayer player in theater mode with a subtitle row's Mine button highlighted"
        width={640}
        spotlight={miningPlayerSpotlight}
    />
</div>

3. Fill out the dialog that appears and click **Export**.

<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
    <Screenshot
        src="/img/generated/mining-dialog.png"
        alt="The Anki export dialog with the mined sentence, definition, image thumbnail, and audio"
        width={400}
    />
    <div style={{ position: 'relative', display: 'inline-block' }}>
        <Screenshot
            src="/img/generated/anki-card.png"
            alt="The resulting Anki card showing the sentence, definition, image, audio, source, and URL"
            width={400}
        />
        <img
            src="/img/anki-logo.svg"
            alt="Anki"
            height={28}
            style={{
                position: 'absolute',
                top: -10,
                left: -10,
                padding: 3,
                background: '#ffffff',
                borderRadius: 8,
                boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
            }}
        />
    </div>
</div>
