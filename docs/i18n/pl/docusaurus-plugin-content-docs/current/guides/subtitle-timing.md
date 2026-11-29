---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Synchronizacja napisów {#subtitle-timing}

Pliki napisów często nie są zsynchronizowane ze źródłem wideo, do którego je wczytujesz. asbplayer umożliwia ręczne dostosowanie czasu wyświetlania napisów.

## Skróty klawiszowe {#keyboard-shortcuts}

Najszybciej zsynchronizujesz napisy za pomocą [skrótów klawiszowych przesunięcia napisów](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Dostępne są dwa zestawy skrótów:

- `Ctrl + Left/Right` lub `Shift + Left/Right`: Dopasuj bieżący znacznik czasu do poprzedniego lub następnego napisu.
- `Ctrl + Shift + Left/Right`: Przesuń bieżący znacznik czasu o `100ms` w lewo lub w prawo.

Zwykle znalezienie właściwego przesunięcia wygląda tak:

1. Poczekaj, aż postać zacznie mówić.
2. Naciskaj `Ctrl + Left/Right`, aż na ekranie pojawi się napis odpowiadający wypowiedzi postaci.
3. Naciskaj `Ctrl + Shift + Right/Left`, aż czas wyświetlania napisu będzie dokładnie odpowiadał wypowiedzi.

## Nakładka sterowania {#overlay-ui}

Nakładka sterowania zawiera przyciski działające tak samo jak powyższe skróty klawiszowe.

1. Przewiń skrajną prawą sekcję do środkowego elementu sterującego.
2. Kliknij lewy lub prawy przycisk, aby dopasować poprzedni lub następny napis do bieżącego znacznika czasu.
3. Kliknij i **przytrzymaj** lewy lub prawy przycisk, aby przesunąć bieżący znacznik czasu o `100ms` w lewo lub w prawo.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
