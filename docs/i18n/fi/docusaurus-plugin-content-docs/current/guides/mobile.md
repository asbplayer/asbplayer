---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android ja iOS {#mobile}

asbplayerin käyttö onnistuu Android- ja iOS-laitteilla, vaikka käyttökokemus onkin rajallisempi kuin tietokoneella.

## Verkkosivusto {#website}

<a href={project.urls.app}>Verkkosivustoa</a> voi käyttää sekä Androidissa että iOS:ssä. Mobiililaitteissa videon ollessa tauolla sen yläreunassa näkyy **päällekkäinen käyttöliittymä**, ja toistoa sekä hakua voi ohjata kosketuselein.

Verkkosivuston voi myös asentaa aloitusnäyttöön progressiivisena verkkosovelluksena offline-käyttöä varten. Katso PWA:n määritysohjeet kohdasta [Asenna sovelluksena (offline)](./install-as-app.md#add-to-home-screen).

:::note
iOS:n Safari ei tue paikallisten tiedostojen pysyviä kahvoja (File System Access API), joten **Palauta viimeisin istunto** ei voi avata paikallisia videotiedostoja automaattisesti uudelleen sovelluksen sulkemisen jälkeen. Valitse videotiedosto uudelleen Tiedostot-apista, kun aloitat uuden istunnon.
:::

### Mediasäätimet ja taustatoisto {#media-controls}

Video näkyy laitteen mediasäätimissä, kuten lukitusnäytössä, iOS:n Ohjauskeskuksessa tai Androidin mediailmoituksessa, ja niissä näkyvät videon otsikko ja kuva. Sieltä voit toistaa, keskeyttää, kelata ja siirtyä taakse- tai eteenpäin määritetyn [hakuaskeleen](../reference/settings.md#seek-interval-seconds) verran. Toisto jatkuu, kun vaihdat toiseen sovellukseen tai lukitset näytön.

:::note
iOS:ssä mediasäätimistä toistaminen sovelluksen ollessa taustalla lakkaa toimimasta, kun videota on pidetty tauolla muutamaa sekuntia pidempään, riippumatta siitä, keskeytitkö sen sovelluksessa vai mediasäätimistä. Mediasäätimet näyttävät toistavan, mutta ääntä ei kuulu eikä video etene. Avaa sovellus, keskeytä toisto ja aloita se uudelleen jatkaaksesi. Tämä on [WebKit-virhe](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Kuva kuvassa {#picture-in-picture}

Kun selain tukee sitä, alaosan säätimissä näkyy **PiP**-painike, joka siirtää videon kelluvaan ikkunaan, jotta voit jatkaa katsomista käyttäessäsi muita sovelluksia.

### Videon kosketuseleet {#video-gestures}

- **Napauta kerran** videota (tai mustien palkkien aluetta), kun haluat käynnistää toiston tai keskeyttää sen.
- **Napauta kahdesti vasemmalta tai oikealta** (näytön uloimmalla 35 prosentilla), kun haluat siirtyä taakse- tai eteenpäin määritetyn [hakuaskeleen](../reference/settings.md#seek-interval-seconds) verran pysäyttämättä toistoa. Saman puolen nopeat lisänapautukset kasvattavat siirtymää jatkuvasti.
- **Pyyhkäise vasemmalle tai oikealle**, kun haluat siirtyä edellisen (pyyhkäisy vasemmalle) tai seuraavan (pyyhkäisy oikealle) tekstityksen alkuun.
- **Napauta tekstitystä tai sanaa**, kun haluat näyttää osoittamalla esiin tulevat annotaatiot (esimerkiksi vain osoittaessa näkyvät lukutavat, määritelmäponnahdukset, korostukset tai sumennetut tekstitykset). Vaihda toiseen sanaan napauttamalla sitä. Voit sulkea annotaatiot napauttamalla uudelleen tai tekstityksen ulkopuolelle.
- **Vedä aikajanaa** alareunan säätimissä, kun haluat selata videota reaaliaikaisen aikaleimaesikatselun avulla (haku tapahtuu, kun vapautat aikajanan).
- Kun upotetun tekstityksen sumennus on käytössä, voit **vetää sumennusmaskia tai muuttaa sen kokoa** kosketuksella.

### Mobiilin päällekkäiskäyttöliittymä {#mobile-overlay}

Mobiilikäyttöliittymän pilleri näkyy videon yläreunassa aina toiston ollessa keskeytettynä (tai tallennuksen aikana).

- **Pyyhkäise keskellä näkyvää lukemaa ylös tai alas**, kun haluat vaihtaa kolmen tilan välillä:
    1. **Nykyinen aikaleima** (`0:00`)
    2. **Tekstityksen siirtymä** (`±0.00`)
    3. **Toistonopeus** (`×1.00`)
- **Napauta siirtymän tai toistonopeuden lukemaa**, kun haluat kirjoittaa tarkan arvon.
- **Napauta lukeman vieressä olevaa `<`- tai `>`-merkkiä**:
    - **Aikaleima**-tilassa siirryt edelliseen tai seuraavaan tekstitykseen (tai määritetyn [hakuaskeleen](../reference/settings.md#seek-interval-seconds) verran, jos tekstityksiä ei ole ladattu).
    - **Tekstityksen siirtymä** -tilassa säädät siirtymää niin, että edellinen tai seuraava tekstitys kohdistuu nykyiseen aikaleimaan.
    - **Toistonopeus**-tilassa hidastat tai nopeutat toistoa määritetyn [toistonopeuden säätöaskeleen](../reference/settings.md#playback-speed-adjust-step) verran.
- **Pidä `<`- tai `>`-merkkiä painettuna**, kun haluat säätää tekstityksen siirtymää toistuvasti ±100 ms (siirtymätilassa) tai toistonopeutta määritetyn [toistonopeuden säätöaskeleen](../reference/settings.md#playback-speed-adjust-step) verran (nopeustilassa).
- Pillerin **toimintopainikkeet**:
    - **Lähetä kortti Ankiin / Tallenna**: napauta, kun haluat lähettää nykyisen tekstityksen (tai aloittaa/lopettaa manuaalisen tallennuksen, kun tekstityksiä ei ole ladattu tai tallennus on käynnissä). Avaa tallennusvalikko **pitämällä painettuna**: voit **Aloittaa tallennuksen** myös silloin, kun tekstityksiä on ladattu, **Kopioida** nykyisen tekstityksen ja valita **Näyttökuvan**, jolla viimeksi lähetetyn kortin kuva korvataan nykyisellä ruudulla.
    - **Tekstitykset**: napauta, kun haluat näyttää tai piilottaa kaikki tekstitykset. Kun ladattuna on useita raitoja, **pidä painettuna**, kun haluat näyttää tai piilottaa yksittäisiä videon tekstitysraitoja.
    - **Toistotilat ja reseptit**: napauta, kun haluat vaihtaa toistotilaa tai reseptiä.
    - **Sanan tila** (näkyy, kun olet napauttanut sanaa raidalla, jolla [**Ota sanojen kerääminen tekstityksistä käyttöön**](../reference/settings.md#enable-word-collection-from-subtitles) on käytössä): määritä sanan tila tai ota **Ohitettu** käyttöön tai pois käytöstä napauttamalla tunnistekuvaketta.

### Tekstityslista {#subtitle-list}

Pystyasennossa tekstityslista näkyy videon alla, vaakasuunnassa sen vieressä. Molemmissa suunnissa listan voi näyttää tai piilottaa videon säätimistä.

- **Napauta tekstitystä**, kun haluat siirtyä siihen. Sanan napauttaminen näyttää osoittamalla esiin tulevat annotaatiot. Kun [**Ota sanojen kerääminen tekstityksistä käyttöön**](../reference/settings.md#enable-word-collection-from-subtitles) on käytössä, kulmaan ilmestyy myös tunnistepainike, jolla voi määrittää sanan tilan tai vaihtaa **Ohitettu**-tilaa. Yhden sormen pitkä painallus käyttää edelleen laitteen omaa tekstinvalintaa (kopiointiin tai hakuun).
- **Pidä kahta sormea tekstitysrivin päällä**, kun haluat siirtyä monivalintatilaan. Valitse tai poista sitten rivejä **napauttamalla muita rivejä** ja vieritä samalla normaalisti yhdellä sormella. Napauta yläpalkin **Lähetä kortti Ankiin** -painiketta lähettääksesi valitun jakson yhdessä tai poistu painamalla **Peruuta** (tai poistamalla viimeisen rivin valinnan).
- **Vedä listaa kolmella sormella** missä tahansa sen kohdassa (tai vedä reunasta), kun haluat muuttaa sen kokoa (pystytilassa ylös tai alas, vaakatilassa vasemmalle tai oikealle). Pystytilassa lista napsahtaa videon kuvasuhdetta vastaavaan korkeuteen, mutta voit säätää sitä edelleen kumpaankin suuntaan. Vaakatilassa pienentäminen pysähtyy, kun video on näytön tasalla.
- **Pidä kolmea sormea tekstityslistalla**, kun haluat avata **Etsi**-hakupalkin (`Ctrl+F`- tai `Cmd+F`-toimintoa vastaava kosketusele).

## Yhdistä tietokoneen AnkiConnectiin ja Yomitaniin {#connecting-to-pc}

Androidissa voit käyttää [AnkiConnect Androidia](#anki-integration) suoraan laitteessa. Jos se ei toimi, haluat mieluummin lähettää kortteja tietokoneen Ankiin, käytät iOS:ää tai haluat [annotaatioiden](./annotation.md) tuen [yomitan-api](https://github.com/yomidevs/yomitan-api)-rajapinnan kautta, voit yhdistää mobiiliasbplayerin tietokoneessa käynnissä olevaan AnkiConnectiin ja `yomitan-api`-rajapintaan.

Helpoin ja luotettavin tapa tähän on [Tailscale](https://tailscale.com/). Se on ilmainen henkilökohtaiseen käyttöön, toimii luotettavasti kotona ja etäyhteydellä, tarjoaa HTTPS:n automaattisesti ja on huomattavasti turvallisempi kuin paikallisten porttien avaaminen suoraan.

1. Asenna Tailscale ja kirjaudu sisään sekä tietokoneella että mobiililaitteella. Ota sitten HTTPS-varmenteet käyttöön Tailscalen hallintakonsolissa.
2. Avaa tietokoneessa AnkiConnect (`8765`) ja halutessasi `yomitan-api` (`19633`) HTTPS-yhteydellä tailnetissä:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (annotaatioita varten)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Avaa mobiililaitteessa (kun Tailscale on yhdistetty) asbplayerin asetukset ja aseta [**AnkiConnect-URL**](../reference/settings.md#ankiconnect-url)- ja [**Yomitan API -URL**](../reference/settings.md#yomitan-api-url) -kohdiksi `tailscale serve` -komennon näyttämät osoitteet `https://<machine>.<tailnet>.ts.net:8765` ja `:19633`.
4. Määritä Tailscale tietokoneessa valvomattomaan tilaan, jotta se jatkaa automaattista toimintaa käynnistyksen yhteydessä. **Ankin** pitää olla avoinna, jotta AnkiConnect toimii, ja **tietokoneen selaimen** pitää olla käynnissä, jotta `yomitan-api` toimii.

:::note
Suora yhteys ilman Tailscalen kaltaista työkalua (esimerkiksi paikallisen lähiverkon IP-osoitteella) vaatii lisämäärityksiä, ei toimi etäyhteydellä ilman porttiohjausta ja voi estyä selaimen sekasisältösääntöjen vuoksi, koska asbplayerin sivusto käyttää HTTPS-yhteyttä.
:::

## Android {#android}

Selainlaajennukset ja AnkiConnect Android on tarkoitettu Android-laitteille.

### Laajennus {#extension}

:::warning
**Monia ominaisuuksia puuttuu**: **sivupaneeli**, **näyttökuvat** ja **WebSocket-käyttöliittymä**. Katso [yhteensopivuus](../compatibility.md#browsers-and-features)-osiosta taulukko, jossa on kunkin selaimen tuetut ja puuttuvat ominaisuudet.
:::

Kuten verkkosivustolla, asbplayerin laajennusta käytetään ensisijaisesti **päällekkäiskäyttöliittymän** kautta. Sivupaneeli ei ole käytettävissä, joten **tekstitykset ladataan valitsemalla asbplayer-painike selaimen laajennusvalikosta**. (Bluetooth-)näppäimistöä ei tarvita, mutta siitä voi olla paljon hyötyä, jos haluat käyttää laajennuksen [pikanäppäimiä](../reference/settings.md#keyboard-shortcuts).

Voit asentaa asbplayerin seuraaviin Android-selaimiin.

#### Firefox for Android {#firefox-for-android}

Asenna asbplayer <a href={project.extension.firefoxAndroid.storeUrl}>AMO-sivulta</a>. Firefox for Androidissa on samat rajoitukset kuin Firefoxissa: DRM-suojattujen suoratoistovideoiden ääntä ei voi tallentaa.

#### Edge Canary {#edge-canary}

Edge Canary on toinen Chromium-pohjainen mobiiliselain, joka voi käyttää laajennuksia. Tätä kirjoitettaessa asbplayerin Edge Canary -versio ei tue äänen tallennusta.
Asenna asbplayer Edge Canaryyn seuraavasti:

1. Lataa asbplayerin `crx`-tiedosto <a href={`${project.urls.repo}/releases/latest`}>julkaisusivulta</a>.
2. Jos kehittäjätila ei ole vielä käytössä, ota se käyttöön Edge Canaryn asetuksissa avaamalla Tietoja Microsoft Edgestä ja napauttamalla koontiversion numeroa useita kertoja.
3. Napauta **Kehittäjän asetukset** -kohdassa **Asenna laajennus crx-tiedostosta** ja valitse lataamasi `crx`-tiedosto.

#### Kiwi Browser (kehitys lopetettu) {#kiwi-browser-discontinued}

Kiwi Browser on Chromium-pohjainen mobiiliselain, joka voi käyttää laajennuksia. Sen kehitys on kuitenkin lopetettu, ja sen voi asentaa vain [GitHub-sivulta](https://github.com/kiwibrowser/src.next/releases). Kun Kiwi Browser on asennettu, voit asentaa asbplayerin Chromen <a href={project.extension.chrome.storeUrl}>verkkokaupasta</a>.

### Anki-integraatio {#anki-integration}

Asenna [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid), jos haluat käyttää Ankia paikallisesti laitteessa. Jos haluat muodostaa yhteyden tietokoneen Ankiin, katso [Yhdistä tietokoneen AnkiConnectiin ja Yomitaniin](#connecting-to-pc).
