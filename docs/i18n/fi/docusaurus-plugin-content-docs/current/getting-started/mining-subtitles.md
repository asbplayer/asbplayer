---
sidebar_position: 2
---

import project, { ankiConnectUrl, appOrigin } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import SpotlightScreenshot from '@site/src/components/SpotlightScreenshot';
import miningPlayerSpotlight from '@site/src/generated/mining-player-spotlight.json';

# Tekstitysten louhinta {#mining-subtitles}

**Lauseiden louhinta** tarkoittaa muistikorttien luomista lauseista. asbplayerilla voit luoda laadukkaita lausekortteja yhdistämällä videon, äänen ja tekstitykset yhdeksi kortiksi. asbplayer integroituu suosittuun **Anki**-muistikorttisovellukseen.

## Ankin käyttöönotto {#setup-anki}

1. Asenna [Anki](https://apps.ankiweb.net/).
2. Lisää [AnkiConnect](https://ankiweb.net/shared/info/2055492159) Ankiin.
3. Jos louhit kortteja videotiedostoista, lisää <code>{appOrigin}</code> AnkiConnectin asetusten `webCorsOriginList`-luetteloon:

   <CodeBlock language="json">{JSON.stringify({
     webCorsOriginList: ['http://localhost', appOrigin],
   }, null, 2)}</CodeBlock>

   :::warning
   AnkiConnectin asetuksissa käytetään JSON-muotoa: jokaisen `webCorsOriginList`-kohdan viimeistä lukuun ottamatta on päätyttävä pilkkuun (`,`), eikä viimeisen kohdan perässä saa olla pilkkua.
   :::

4. Lisää **pakka**.
5. Lisää **muistiinpanotyyppi**.
   Suosittelemme luomaan oman muistiinpanotyypin tai käyttämään valmista tyyppiä. Jos haluat päästä nopeasti alkuun, luo perustyyppi seuraavasti:
   1. Valitse Työkalut → Hallitse muistiinpanotyyppejä.
   2. Lisää ”Perus”-muistiinpanotyyppi.
   3. Määritä **kentät**:
      - Sentence
      - Word
      - Definition
      - Image
      - Audio
      - Source
      - URL
   4. Määritä **kortti**:
      - Etupuoli:
        ```
        {{Sentence}}
        ```
      - Kääntöpuoli:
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

## asbplayerin määrittäminen {#configure-asbplayer}

1. Avaa <a href={new URL('?view=settings', project.urls.app).href}>asbplayerin asetukset</a>.
2. Aseta [**"Anki Connect" URL**](../reference/settings.md#ankiconnect-url) vastaamaan AnkiConnect-asetusten arvoja `webBindAddress` ja `webBindPort` (oletusarvo on <code>{ankiConnectUrl}</code>) ja aseta [**Anki Connect -API-avain**](../reference/settings.md#ankiconnect-api-key), jos `apiKey` on määritetty.
3. Valitse juuri luomasi **pakka** ja **muistiinpanotyyppi**.
4. Valitse muistiinpanotyypistä vastaava kenttä kullekin **lauseen**, **määritelmän**, **sanan**, **äänen**, **kuvan**, **lähteen** ja **URL-osoitteen** kentälle.

## Sanakirjasovelluksen asentaminen {#install-a-dictionary-app}

asbplayerissa ei ole sisäänrakennettua sanakirjaa. Suosittelemme asentamaan sanakirjasovelluksen, jotta korttien **Määritelmä**-kentän täyttäminen on helppoa. Tässä on kaksi suosittua vaihtoehtoa:

- [Yomitan](https://yomitan.wiki/) on selainlaajennus, jolla voit etsiä sanoja viemällä osoittimen niiden päälle. Se kehitettiin alun perin japanille, mutta se alkaa tukea myös muita kieliä.
- [VocabSieve](https://docs.freelanguagetools.org/) on itsenäinen kieltenoppimissovellus, joka tukee eurooppalaisia kieliä.

## Tekstitysten louhinta {#mine-subtitles}

1. [Lataa tekstitykset](./loading-subtitles.md) mihin tahansa videolähteeseen.
2. Napsauta **Lähetä tekstitykset Ankin** <NoteAddIcon /> -painiketta.

<div style={{ marginBottom: 24 }}>
    <SpotlightScreenshot
        src="/img/generated/mining-player.png"
        alt="The asbplayer player in theater mode with a subtitle row's Mine button highlighted"
        width={640}
        spotlight={miningPlayerSpotlight}
    />
</div>
3. Täytä avautuva valintaikkuna ja napsauta **Vie**.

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
