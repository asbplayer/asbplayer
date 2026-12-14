---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android i iOS {#mobile}

Korzystanie z asbplayera na urządzeniach z Androidem i iOS jest możliwe, choć interfejs jest bardziej ograniczony niż na komputerze.

## Strona internetowa {#website}

Ze <a href={project.urls.app}>strony internetowej</a> można korzystać zarówno na Androidzie, jak i iOS. Na urządzeniach mobilnych, gdy odtwarzanie jest wstrzymane, u góry wideo wyświetla się **interfejs nakładki**. Do sterowania odtwarzaniem i wyszukiwaniem służą gesty dotykowe.

Stronę można też zainstalować na ekranie głównym jako progresywną aplikację internetową, aby korzystać z niej offline. Konfigurację PWA opisano w sekcji [Instalowanie jako aplikacji (offline)](./install-as-app.md#add-to-home-screen).

:::note
Safari w systemie iOS nie obsługuje trwałych uchwytów do plików lokalnych (interfejsu File System Access API), dlatego po zamknięciu aplikacji funkcja **Przywróć ostatnią sesję** nie może automatycznie ponownie otworzyć lokalnych plików wideo. Rozpoczynając nową sesję, wybierz plik wideo ponownie w aplikacji Pliki.
:::

### Sterowanie multimediami i odtwarzanie w tle {#media-controls}

Wideo pojawia się w sterowaniu multimediami urządzenia — na przykład na ekranie blokady, w Centrum sterowania w iOS lub w powiadomieniu multimedialnym w Androidzie — wraz z tytułem i klatką z wideo. Możesz tam odtwarzać, wstrzymywać, przewijać oraz przeskakiwać do tyłu lub do przodu o skonfigurowany [interwał wyszukiwania](../reference/settings.md#seek-interval-seconds). Odtwarzanie trwa po przełączeniu do innej aplikacji lub zablokowaniu ekranu.

:::note
W iOS odtwarzanie ze sterowania multimediami, gdy aplikacja działa w tle, przestaje działać, jeśli wideo było wstrzymane dłużej niż kilka sekund — niezależnie od tego, czy wstrzymasz je w aplikacji, czy w sterowaniu multimediami. Sterowanie multimediami pokazuje, że odtwarzanie trwa, ale nie ma dźwięku, a wideo się nie przesuwa. Otwórz aplikację, a następnie wstrzymaj i wznów odtwarzanie, aby kontynuować. To [błąd WebKit](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Obraz w obrazie {#picture-in-picture}

Jeśli przeglądarka to obsługuje, dolne elementy sterowania pokazują przycisk **PiP**, który przenosi wideo do pływającego okna, dzięki czemu możesz dalej je oglądać, korzystając z innych aplikacji.

### Gesty wideo {#video-gestures}

- **Jedno dotknięcie** wideo (lub obszaru z czarnymi pasami) przełącza odtwarzanie i pauzę.
- **Dwukrotne dotknięcie z lewej lub prawej strony** (zewnętrznych 35% ekranu) przewija wstecz lub do przodu o skonfigurowany [interwał wyszukiwania](../reference/settings.md#seek-interval-seconds), bez wstrzymywania odtwarzania. Kolejne szybkie dotknięcia po tej samej stronie kumulują się.
- **Przesunięcie palcem w lewo lub w prawo** przenosi na początek poprzedniego (w lewo) lub następnego (w prawo) napisu.
- **Dotknij napisu lub słowa**, aby wyświetlić adnotacje po najechaniu kursorem (np. odczyty widoczne tylko po najechaniu, wyskakujące objaśnienia, wyróżnienia lub rozmyte napisy). Dotknij innego słowa, aby je wybrać. Aby zamknąć adnotacje, dotknij ponownie lub poza napisem.
- **Przeciągnij oś czasu** w dolnych elementach sterujących, aby przewijać z podglądem bieżącego znacznika czasu (przewijanie nastąpi po zwolnieniu).
- Gdy rozmycie napisów wtopionych w obraz jest włączone, możesz dotykiem **przeciągnąć lub zmienić rozmiar maski rozmycia**.

### Nakładka mobilna {#mobile-overlay}

Pasek nakładki mobilnej pojawia się u góry wideo, gdy odtwarzanie jest wstrzymane (lub podczas nagrywania).

- **Przesuń palcem w górę lub w dół** na środkowym wskazaniu, aby przełączać trzy tryby:
    1. **Bieżący znacznik czasu** (`0:00`)
    2. **Przesunięcie napisów** (`±0.00`)
    3. **Szybkość odtwarzania** (`×1.00`)
- **Dotknij wskazania przesunięcia lub szybkości odtwarzania**, aby wpisać dokładną wartość.
- **Dotknij `<` lub `>`** obok wskazania:
    - W trybie **znacznika czasu** przechodzi do poprzedniego lub następnego napisu (albo o skonfigurowany [interwał wyszukiwania](../reference/settings.md#seek-interval-seconds), gdy nie wczytano napisów).
    - W trybie **przesunięcia napisów** zmienia przesunięcie, aby dopasować poprzedni lub następny napis do bieżącego znacznika czasu.
    - W trybie **szybkości odtwarzania** zmniejsza lub zwiększa szybkość o skonfigurowany [krok zmiany szybkości odtwarzania](../reference/settings.md#playback-speed-adjust-step).
- **Naciśnij i przytrzymaj `<` lub `>`**, aby wielokrotnie zmieniać przesunięcie napisów o ±100 ms (w trybie przesunięcia) lub szybkość odtwarzania o skonfigurowany [krok zmiany szybkości odtwarzania](../reference/settings.md#playback-speed-adjust-step) (w trybie szybkości).
- **Przyciski akcji** na pasku:
    - **Wykop / Nagraj**: dotknij, aby wykopać bieżący napis (lub rozpocząć/zatrzymać ręczne nagrywanie, gdy nie wczytano napisów albo trwa nagrywanie). **Naciśnij i przytrzymaj**, aby otworzyć menu przechwytywania: **Rozpocznij nagrywanie** (także przy wczytanych napisach), **Kopiuj** bieżący napis lub użyj opcji **Zrzut ekranu**, aby zastąpić obraz ostatniej wykopanej karty bieżącą klatką.
    - **Napisy**: dotknij, aby włączyć lub wyłączyć wszystkie napisy. Jeśli wczytano wiele ścieżek, **naciśnij i przytrzymaj**, aby osobno przełączać ścieżki napisów wideo.
    - **Tryby odtwarzania i receptury**: dotknij, aby przełączać tryby odtwarzania i receptury.
    - **Status słowa** (pojawia się po dotknięciu słowa na ścieżce z włączoną opcją [**Włącz zbieranie słów z napisów**](../reference/settings.md#enable-word-collection-from-subtitles)): dotknij ikony tagu, aby ustawić status słowa lub przełączyć **Zignorowane**.

### Lista napisów {#subtitle-list}

W orientacji pionowej lista napisów znajduje się pod wideo, a w poziomej – obok niego. W obu orientacjach można ją włączać i wyłączać za pomocą elementów sterujących wideo.

- **Dotknij napisu**, aby do niego przejść. Dotknięcie słowa wyświetla adnotacje po najechaniu. Po włączeniu opcji [**Włącz zbieranie słów z napisów**](../reference/settings.md#enable-word-collection-from-subtitles) w rogu pojawia się też przycisk tagu, który pozwala ustawić status lub przełączyć **Zignorowane**. Długie naciśnięcie jednym palcem nadal uruchamia natywne zaznaczanie tekstu (do kopiowania lub wyszukiwania).
- **Przytrzymaj dwa palce** na wierszu napisów, aby włączyć tryb wielokrotnego wyboru, a następnie **dotykaj kolejnych wierszy**, aby je zaznaczyć lub odznaczyć. Możesz normalnie przewijać jednym palcem. Dotknij **Wykop** na górnym pasku, aby wykopać zaznaczony zakres razem, albo **Anuluj** (lub odznacz ostatni wiersz), aby wyjść.
- **Przeciągnij trzema palcami** w dowolnym miejscu listy napisów (lub przeciągnij jej krawędź), aby zmienić jej rozmiar (w górę lub w dół w pionie, w lewo lub w prawo w poziomie). W pionie lista zatrzaskuje się na wysokości odpowiadającej proporcjom wideo, ale nadal można ją regulować w obu kierunkach. W poziomie zmniejszanie kończy się, gdy wideo wyrówna się z ekranem.
- **Przytrzymaj trzy palce** na liście napisów, aby otworzyć pasek wyszukiwania **Znajdź** (dotykowy odpowiednik `Ctrl+F` / `Cmd+F`).

## Łączenie z AnkiConnect i Yomitan na komputerze {#connecting-to-pc}

Na Androidzie można uruchomić [AnkiConnect Android](#anki-integration) bezpośrednio na urządzeniu. Jeśli to nie działa, wolisz wykopywać materiały do Anki na komputerze, używasz iOS lub chcesz korzystać z [adnotacji](./annotation.md) przez [yomitan-api](https://github.com/yomidevs/yomitan-api), możesz połączyć mobilny asbplayer z AnkiConnect i `yomitan-api` działającymi na komputerze.

Najłatwiej i najpewniej skonfigurować to za pomocą [Tailscale](https://tailscale.com/). Jest bezpłatny do użytku osobistego, działa niezawodnie w domu i poza nim, automatycznie zapewnia HTTPS i jest znacznie bezpieczniejszy niż bezpośrednie udostępnianie lokalnych portów.

1. Zainstaluj Tailscale i zaloguj się na komputerze oraz urządzeniu mobilnym, a następnie włącz certyfikaty HTTPS w konsoli administracyjnej Tailscale.
2. Na komputerze udostępnij przez HTTPS w tailnecie AnkiConnect (`8765`) oraz, opcjonalnie, `yomitan-api` (`19633`):

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (do adnotacji)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Na urządzeniu mobilnym połączonym z Tailscale otwórz ustawienia asbplayera i ustaw [**URL AnkiConnect**](../reference/settings.md#ankiconnect-url) oraz [**URL API Yomitan**](../reference/settings.md#yomitan-api-url) na adresy `https://<machine>.<tailnet>.ts.net:8765` i `:19633` wyświetlone przez `tailscale serve`.
4. Skonfiguruj Tailscale na komputerze w trybie bez nadzoru, aby uruchamiał się automatycznie. Pamiętaj, że **Anki** musi pozostać otwarte, aby działał AnkiConnect, a **przeglądarka na komputerze** musi być uruchomiona, aby działało `yomitan-api`.

:::note
Bezpośrednie połączenie bez narzędzia takiego jak Tailscale (np. przez lokalny adres IP sieci LAN) wymaga dodatkowej konfiguracji, nie działa zdalnie bez przekierowania portów i może zostać zablokowane przez reguły dotyczące mieszanej zawartości w przeglądarce, ponieważ strona asbplayera używa HTTPS.
:::

## Android {#android}

Rozszerzenia przeglądarek i AnkiConnect Android są przeznaczone dla urządzeń z Androidem.

### Rozszerzenie {#extension}

:::warning
**Brakuje wielu funkcji**: **panelu bocznego**, **zrzutów ekranu** i **interfejsu WebSocket**. Tabela obsługiwanych i nieobsługiwanych funkcji w poszczególnych przeglądarkach znajduje się w sekcji [zgodności](../compatibility.md#browsers-and-features).
:::

Podobnie jak na stronie internetowej, głównym sposobem korzystania z rozszerzenia asbplayera jest **interfejs nakładki**. Nie ma panelu bocznego, więc **napisy wczytuje się, wybierając przycisk asbplayera z menu rozszerzeń przeglądarki**. Klawiatura (Bluetooth) nie jest konieczna, ale może się przydać osobom, które wolą używać [skrótów klawiaturowych](../reference/settings.md#keyboard-shortcuts) w rozszerzeniu.

Poniżej wymieniono przeglądarki na Androida, w których można zainstalować asbplayer.

#### Firefox na Androida {#firefox-for-android}

Zainstaluj asbplayer ze <a href={project.extension.firefoxAndroid.storeUrl}>strony AMO</a>. Firefox na Androida ma te same ograniczenia co Firefox – nie może nagrywać dźwięku ze strumieni chronionych przez DRM.

#### Edge Canary {#edge-canary}

Edge Canary to kolejna przeglądarka mobilna oparta na Chromium, która obsługuje rozszerzenia. W chwili pisania tego tekstu asbplayer w Edge Canary nie obsługuje nagrywania dźwięku.
Aby zainstalować asbplayer w Edge Canary:

1. Pobierz plik `crx` asbplayera ze <a href={`${project.urls.repo}/releases/latest`}>strony wydań</a>.
2. Jeśli nie jest jeszcze włączony, aktywuj tryb dewelopera w ustawieniach Edge Canary: otwórz „Microsoft Edge — informacje” i naciśnij kilka razy ciąg z numerem kompilacji.
3. W **Opcjach programisty** naciśnij **Instaluj rozszerzenie przez crx** i wybierz pobrany plik `crx`.

#### Kiwi Browser (wycofana) {#kiwi-browser-discontinued}

Kiwi Browser to mobilna przeglądarka oparta na Chromium, która obsługuje rozszerzenia. Jej rozwój został jednak zakończony, a jedynym sposobem instalacji jest [strona GitHub](https://github.com/kiwibrowser/src.next/releases). Po zainstalowaniu Kiwi Browser możesz zainstalować asbplayer ze <a href={project.extension.chrome.storeUrl}>sklepu Chrome</a>.

### Integracja z Anki {#anki-integration}

Zainstaluj [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid), aby korzystać z lokalnej integracji z Anki na urządzeniu. Jeśli wolisz połączyć się z Anki na komputerze, zobacz [Łączenie z AnkiConnect i Yomitan na komputerze](#connecting-to-pc).
