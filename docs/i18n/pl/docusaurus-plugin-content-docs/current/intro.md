---
sidebar_position: 1
---

import project from '@site/src/project';

# Czym jest asbplayer? {#what-is-asbplayer}

## Asystent do nauki języków {#a-language-learning-assistant}

**asbplayer** to asystent do nauki języków, który ułatwia naukę za pomocą filmów z napisami. Jego pierwotny autor stworzył go na własny użytek, aby uczyć się japońskiego metodą [AJATT](https://tatsumoto-ren.github.io/blog/whats-ajatt.html). Później asbplayer zyskał popularność w społeczności uczącej się japońskiego [Refold](https://refold.la/) jako narzędzie do **kopania zdań** i pracy z **napisami**. Zestaw funkcji asbplayera stale się rozwija. Możesz za jego pomocą:

- **Łatwo tworzyć wysokiej jakości fiszki multimedialne** na podstawie filmów z napisami.
- **Wczytywać napisy z możliwością zaznaczania tekstu do większości źródeł wideo**, także strumieniowych. Możesz korzystać z **automatycznie wykrywanych napisów** w popularnych serwisach, takich jak Netflix i YouTube, lub z własnych **plików z napisami**. Zapasowy ogólny algorytm wykrywania pozwala asbplayerowi znaleźć napisy na 85% pozostałych serwisów strumieniowych.
- **Przewijać nagranie według napisów** za pomocą **interaktywnej listy napisów**.
- **Używać konfigurowalnych [skrótów klawiszowych](./reference/settings.md#keyboard-shortcuts)**, aby korzystać z większości funkcji asbplayera.
- **Usprawniać naukę języka** za pomocą **trybów odtwarzania**, takich jak:
    - **Odtwarzanie skondensowane**: pomijanie fragmentów filmu bez napisów.
    - **Przyspieszone odtwarzanie**: przyspieszanie fragmentów filmu bez napisów.
    - **Automatyczna pauza**: automatyczne zatrzymywanie na początku lub końcu każdego napisu.
    - **Powtarzanie**: automatyczne powtarzanie napisów bez końca lub określoną liczbę razy.
- **Korzystać z konfigurowalnych [przepisów](./guides/recipes.md)**, aby tworzyć i importować ustawienia immersji wykorzystujące rozbudowane funkcje odtwarzania asbplayera.
- **Integrować się z zewnętrznymi rozszerzeniami przeglądarki** przez [zewnętrzne API](./reference/external-api.md) rozszerzenia.
- **Dodawać adnotacje do napisów** za pomocą narzędzi takich jak [Yomitan](https://yomitan.wiki/)
    - **Stylizację słów** (kolor, podkreślenie, obramowanie itp.) zależną od ich statusu (niezebrane/nieznane/w trakcie nauki itp.), synchronizowanego z Anki lub WaniKani albo śledzonego lokalnie w asbplayerze.
    - **Adnotacje odczytu** wyświetlane nad każdym słowem lub zależnie od jego statusu.
    - **Adnotacje akcentu**, na przykład akcentu wyrazowego.
    - **Adnotacje częstotliwości** oparte na rankingu, wyświetlane pod każdym słowem lub zależnie od jego statusu.
    - **Adnotacje glosariusza** zawierające krótką definicję lub objaśnienie słowa.
    - **Statystyki i rozumienie** dotyczące znanych Ci słów w bieżącym materiale.
    - **Adaptacyjne odtwarzanie**, które wykorzystuje **tryby odtwarzania** i dane adnotacji, aby dostosować naukę.
    - **Przeglądarkę słów** do zarządzania słowami lokalnymi i przeglądania słów synchronizowanych ze źródeł zewnętrznych.
    - Wiele innych funkcji w przyszłych wydaniach! W planach są między innymi:
        - **Automatyczne kopanie** ze słów niezebranych, nieznanych lub będących w trakcie nauki.
        - **Rozbudowane tworzenie kart Anki** do generowania wysokiej jakości fiszek z napisów z adnotacjami.
        - **Statystyki i rozumienie** dotyczące znanych Ci słów w różnych materiałach.

## Strona i rozszerzenie przeglądarki {#a-website-and-browser-extension}

Aby asbplayer był jak najszerzej dostępny, oferujemy go w dwóch formach: jako <a href={project.urls.app}>stronę</a> obsługującą lokalne pliki wideo oraz <a href={project.extension.chrome.storeUrl}>rozszerzenie przeglądarki</a> do odtwarzania wideo strumieniowego. Żadna z tych form nie wymaga drugiej, ale razem zapewniają płynniejsze korzystanie z asbplayera.

## Dlaczego warto korzystać z asbplayera? {#why-use-asbplayer}

- Chcesz oglądać filmy z napisami, których tekst można zaznaczać.
- Chcesz tworzyć wysokiej jakości fiszki multimedialne na podstawie wideo i napisów.
- Korzystasz z mało znanych źródeł wideo, których nie obsługują podobne narzędzia.
- Dobrze radzisz sobie z narzędziami. Aby uzyskać pełny zestaw do nauki języka, prawdopodobnie trzeba będzie połączyć asbplayera z innymi narzędziami (na przykład aplikacją słownikową).
- Nie chcesz płacić. asbplayer jest darmowy i ma otwarty kod źródłowy.
