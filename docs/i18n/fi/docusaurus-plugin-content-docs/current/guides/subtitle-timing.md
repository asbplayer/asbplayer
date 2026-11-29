---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Tekstityksen ajoitus {#subtitle-timing}

Tekstitystiedostot eivät useinkaan ole ajoitettu lataamaasi videolähteeseen. asbplayer tarjoaa tapoja säätää tekstityksen ajoitusta manuaalisesti.

## Pikanäppäimet {#keyboard-shortcuts}

Nopein tapa korjata tekstityksen ajoitus on käyttää [tekstityksen siirtymän pikanäppäimiä](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Siirtymän säätämiseen on kaksi pikanäppäinsarjaa:

- `Ctrl + Left/Right` tai `Shift + Left/Right`: kohdista nykyinen aikaleima vasempaan tai oikeaan tekstitykseen.
- `Ctrl + Shift + Left/Right`: siirrä nykyistä aikaleimaa `100ms` vasemmalle tai oikealle.

Useimmiten oikea siirtymä löytyy näin:

1. Odota, että hahmo alkaa puhua.
2. Paina `Ctrl + Left/Right`, kunnes hahmon puhetta vastaava tekstitys näkyy näytöllä.
3. Paina `Ctrl + Shift + Right/Left`, kunnes tekstityksen ajoitus vastaa tarkasti puhetta.

## Päällekkäiskäyttöliittymä {#overlay-ui}

Päällekkäiskäyttöliittymän painikkeet suorittavat samat toiminnot kuin yllä mainitut pikanäppäimet.

1. Selaa oikeanpuoleisessa osiossa **keskimmäisen** säätimen kohdalle.
2. Kohdista vasen tai oikea tekstitys nykyiseen aikaleimaan napsauttamalla vasenta tai oikeaa painiketta.
3. Siirrä nykyistä aikaleimaa `100ms` vasemmalle tai oikealle napsauttamalla vasenta tai oikeaa painiketta ja **pitämällä sitä painettuna**.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
