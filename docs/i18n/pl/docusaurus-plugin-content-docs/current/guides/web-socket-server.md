---
sidebar_position: 9
---

import project, { webSocketHttpUrl } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

# Serwer WebSocket {#websocket-server}

asbplayer wykorzystuje dwukierunkowe połączenia WebSocket, aby udostępnić interfejs dostępny spoza przeglądarki.

W tym rozwiązaniu asbplayer jest **klientem WebSocket**, który utrzymuje połączenie z **serwerem WebSocket** działającym lokalnie na komputerze użytkownika. Serwer udostępnia interfejs HTTP, który wysyła polecenia do klienta asbplayer. Dokumentacja techniczna dołączonego serwera znajduje się [tutaj](../reference/external-api.md).

Serwer powstał, aby umożliwić kopanie jednym kliknięciem: uzupełnia żądania `addNote` wysyłane do AnkiConnect o materiały dostarczane przez asbplayera. Dlatego jedną z jego głównych funkcji jest także działanie jako **serwer proxy AnkiConnect**.

:::note
Zalecanym sposobem kopania jednym kliknięciem jest użycie [dodatku Anki asbplayera](./one-click-mining.md#install-the-asbplayer-anki-add-on). Opisany poniżej serwer proxy AnkiConnect stanowi alternatywę.
:::

## Uruchamianie serwera {#run-the-server}

1. Sklonuj <a href={project.urls.repo}>repozytorium asbplayera</a>.

    <CodeBlock language="bash">{`git clone ${project.urls.repo}.git asbplayer`}</CodeBlock>

2. Jeśli jeszcze tego nie zrobiono, zainstaluj [Golang](https://go.dev/dl/).
3. Uruchom serwer:

    ```
    cd asbplayer/scripts/web-socket-server
    go run .
    ```

Serwer proxy zużywa niewiele zasobów, więc można pozostawić go uruchomionego w tle. W systemie Windows można zminimalizować go do zasobnika systemowego za pomocą [RBTray](https://github.com/benbuck/rbtray).

## Łączenie asbplayera z serwerem {#connect-asbplayer-to-the-server}

Skonfiguruj i włącz klienta WebSocket asbplayera w <a href={new URL('?view=settings#misc-settings', project.urls.app).href}>pozostałych ustawieniach</a>. Domyślnie asbplayer korzysta już z domyślnego adresu IP i portu serwera WebSocket, więc zwykle wystarczy włączyć klienta WebSocket.

## Kopanie jednym kliknięciem przez serwer proxy AnkiConnect {#one-click-mining-with-the-ankiconnect-proxy}

Postępuj zgodnie z instrukcjami na [stronie Yomitan](https://yomitan.wiki/), aby zainstalować aplikację i skonfigurować słownik dla języka, którego się uczysz.

Następnie skonfiguruj Yomitan:

- URL AnkiConnect powinien wskazywać serwer proxy AnkiConnect zamiast samego AnkiConnect. Domyślny URL proxy to <code>{webSocketHttpUrl}</code>.
- Yomitan powinien używać tego samego **typu notatki** co asbplayer.

Kopanie zdań za pomocą Yomitan od razu uzupełnia definicję słowa, obraz i dźwięk. Aby tworzyć fiszki jednym kliknięciem, ustaw `POST_MINE_ACTION` serwera proxy na `2` (aktualizacja ostatniej karty). Szczegóły znajdziesz w sekcji [konfiguracji serwera](#server-configuration).

Aby zawsze używać tekstu napisów asbplayera w polu Zdanie, włącz w ustawieniach **Kopania** opcję [**Zawsze używaj tekstu napisów w polu zdania**](../reference/settings.md#always-use-subtitle-text-for-sentence-field). Zastąpi ona tekst zdania z Yomitan tekstem napisu ze wszystkich ścieżek, z którego tworzysz fiszkę.

## Dokumentacja API {#api-reference}

Opis poleceń, które można wysyłać do asbplayera przez połączenie WebSocket, znajdziesz w [dokumentacji technicznej](../reference/external-api.md#commands).

## Interfejs HTTP {#http-based-api}

Serwer WebSocket implementuje interfejs oparty na HTTP, który wykonuje opisane [polecenia](../reference/external-api#external-api).

- `POST asbplayer/load-subtitles` (opcjonalne `mediaId` w treści żądania) (<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/load-subtitles`}>skrypt</a>)
- `POST asbplayer/mine-subtitle` (argumenty w formacie JSON `{ fields, postMineAction, mediaId?, noteId?, asbplayerCardId? }`) (<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/mine-subtitle`}>skrypt</a>)
- `POST asbplayer/seek` (opcjonalne `mediaId` w treści żądania) (<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/seek`}>skrypt</a>)
- `GET asbplayer/bound-media` (<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/bound-media`}>skrypt</a>)
- `GET asbplayer/subtitles` (opcjonalne `?mediaId=...&trackNumbers=0,1`) (<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/subtitles`}>skrypt</a>)
- `GET asbplayer/mining-history` (<a href={`${project.urls.repo}/blob/main/scripts/web-socket-server/cli/mining-history`}>skrypt</a>)

## Serwer proxy AnkiConnect {#ankiconnect-proxy}

Serwer WebSocket działa również jako serwer proxy AnkiConnect, który umożliwia uzupełnianie żądań `addNote` o kontekst dostarczany przez asbplayera, na przykład dźwięk i zrzuty ekranu.

Serwer proxy przekazuje wszystkie żądania AnkiConnect bez zmian, z wyjątkiem `addNote`. Jego działanie w przypadku `addNote` zależy od wartości `POST_MINE_ACTION` w opisanej poniżej konfiguracji.

## Konfiguracja serwera {#server-configuration}

Konfigurację serwera określa plik `.env` umieszczony w tym samym katalogu co serwer. Poniżej znajduje się przykładowy plik z objaśnieniami.

```
# Port, na którym będzie nasłuchiwać serwer proxy
PORT=8766

# URL AnkiConnect
ANKI_CONNECT_URL=http://127.0.0.1:8765

# Działanie asbplayera po otrzymaniu przez serwer proxy żądania addNote
# 0 = 'Nic nie rób'
# 1 = 'Pokaż okno dialogowe Anki'
# 2 = 'Zaktualizuj ostatnią kartę' (aktualizuje ostatnią kartę multimediami asbplayera PO przekazaniu oryginalnego żądania addNote)
# 3 = 'Wyeksportuj kartę'
POST_MINE_ACTION=2
```
