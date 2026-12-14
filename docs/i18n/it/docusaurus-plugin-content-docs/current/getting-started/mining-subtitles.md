---
sidebar_position: 2
---

import project, { ankiConnectUrl, appOrigin } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import SpotlightScreenshot from '@site/src/components/SpotlightScreenshot';
import miningPlayerSpotlight from '@site/src/generated/mining-player-spotlight.json';

# Creare flashcard da sottotitoli {#mining-subtitles}

La **creazione di flashcard da frasi** consiste nel creare carte a partire da frasi. asbplayer consente di creare flashcard di alta qualità combinando video, audio e sottotitoli in un'unica carta. asbplayer si integra con **Anki**, una popolare applicazione per le flashcard.

## Configurare Anki {#setup-anki}

1. Installa [Anki](https://apps.ankiweb.net/).
2. Aggiungi [AnkiConnect](https://ankiweb.net/shared/info/2055492159) ad Anki.
3. Se crei flashcard da file video, aggiungi <code>{appOrigin}</code> a `webCorsOriginList` nelle impostazioni di AnkiConnect:

   <CodeBlock language="json">{JSON.stringify({
     webCorsOriginList: ['http://localhost', appOrigin],
   }, null, 2)}</CodeBlock>

   :::warning
   Le impostazioni di AnkiConnect usano il formato JSON: ogni voce di `webCorsOriginList`, tranne l’ultima, deve terminare con una virgola (`,`) e l’ultima non deve avere una virgola finale.
   :::

4. Aggiungi un **Mazzo**.
5. Aggiungi un **Tipo di nota**.
   Ti consigliamo di creare un tipo di nota personalizzato o di usarne uno già pronto. Se vuoi iniziare subito, segui questi passaggi per creare un tipo di nota di base:
   1. Fai clic su Strumenti → Gestisci tipi di nota.
   2. Aggiungi un tipo di nota «Base».
   3. Configura i **Campi**:
      - Sentence
      - Word
      - Definition
      - Image
      - Audio
      - Source
      - URL
   4. Configura la **Carta**:
      - Fronte:
        ```
        {{Sentence}}
        ```
      - Retro:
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

## Configurare asbplayer {#configure-asbplayer}

1. Apri le <a href={new URL('?view=settings', project.urls.app).href}>impostazioni di asbplayer</a>.
2. Imposta l’[**URL di Anki Connect**](../reference/settings.md#ankiconnect-url) in modo che corrisponda a `webBindAddress` e `webBindPort` nella configurazione di AnkiConnect (il valore predefinito è <code>{ankiConnectUrl}</code>) e imposta la [**chiave API di Anki Connect**](../reference/settings.md#ankiconnect-api-key) se `apiKey` è configurato.
3. Seleziona il **Mazzo** e il **Tipo di nota** appena creati.
4. Per ciascuno dei campi **Sentence**, **Definition**, **Word**, **Audio**, **Image**, **Source** e **URL**, seleziona il campo corrispondente nel tipo di nota.

## Installare un'app di dizionario {#install-a-dictionary-app}

asbplayer non include un dizionario. Ti consigliamo di installare un'app di dizionario per compilare facilmente il campo **Definition** delle carte. Eccone alcune molto usate:

- [Yomitan](https://yomitan.wiki/) è un'estensione per browser che permette di cercare le parole passandoci sopra con il puntatore. Inizialmente era stata creata per il giapponese, ma sta iniziando a supportare anche altre lingue.
- [VocabSieve](https://docs.freelanguagetools.org/) è un'app autonoma per l'apprendimento delle lingue che supporta quelle europee.

## Creare flashcard da sottotitoli {#mine-subtitles}

1. [Carica i sottotitoli](./loading-subtitles.md) su una sorgente video.
2. Fai clic sul pulsante **Estrai sottotitolo** <NoteAddIcon />.

<div style={{ marginBottom: 24 }}>
    <SpotlightScreenshot
        src="/img/generated/mining-player.png"
        alt="The asbplayer player in theater mode with a subtitle row's Mine button highlighted"
        width={640}
        spotlight={miningPlayerSpotlight}
    />
</div>
3. Compila la finestra di dialogo e fai clic su **Esporta**.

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
