---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android e iOS {#mobile}

Anche se l'esperienza d'uso è più limitata rispetto al computer, è possibile usare asbplayer su dispositivi Android e iOS.

## Sito web {#website}

Il <a href={project.urls.app}>sito web</a> può essere usato sia su Android sia su iOS. Sui dispositivi mobili, quando la riproduzione è in pausa viene visualizzata in cima al video l'**interfaccia sovrapposta**, insieme ai gesti touch per controllare la riproduzione e spostarsi nel video.

Il sito web può anche essere installato nella schermata Home come app web progressiva per l'uso offline. Consulta [Installa come app (offline)](./install-as-app.md#add-to-home-screen) per configurare la PWA.

:::note
Safari su iOS non supporta i riferimenti persistenti ai file locali (l'API File System Access), quindi **Ripristina ultima sessione** non può riaprire automaticamente i file video locali dopo la chiusura dell'app. Quando inizi una nuova sessione, seleziona di nuovo il file video dall'app File.
:::

### Controlli multimediali e riproduzione in background {#media-controls}

Il video compare nei controlli multimediali del dispositivo, ad esempio nella schermata di blocco, nel Centro di controllo su iOS o nella notifica multimediale su Android, con il titolo e un fotogramma del video. Da lì puoi riprodurre, mettere in pausa, scorrere e cercare indietro o avanti in base all'[intervallo di ricerca](../reference/settings.md#seek-interval-seconds) configurato. La riproduzione continua quando passi a un'altra app o blocchi lo schermo.

:::note
Su iOS, la riproduzione dai controlli multimediali con l'app in background smette di funzionare quando il video è in pausa da più di qualche secondo, indipendentemente dal fatto che tu lo abbia messo in pausa nell'app o dai controlli multimediali. I controlli multimediali mostrano la riproduzione in corso, ma non c'è audio e il video non avanza. Apri l'app, poi metti in pausa e riproduci per continuare. Si tratta di un [bug di WebKit](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Picture-in-picture {#picture-in-picture}

Quando il browser lo supporta, i controlli in basso mostrano un pulsante **PiP** che sposta il video in una finestra flottante, così puoi continuare a guardarlo mentre usi altre app.

### Gesti video {#video-gestures}

- **Tocca una volta** il video (o l'area delle bande nere) per avviare o mettere in pausa la riproduzione.
- **Tocca due volte a sinistra o a destra** (nel 35% esterno dello schermo) per spostarti indietro o avanti dell'intervallo di [ricerca](../reference/settings.md#seek-interval-seconds) configurato senza mettere in pausa la riproduzione. Altri tocchi rapidi sullo stesso lato si sommano continuamente.
- **Scorri verso sinistra o verso destra** per raggiungere l'inizio del sottotitolo precedente (scorrimento a sinistra) o successivo (scorrimento a destra).
- **Tocca un sottotitolo o una parola** per mostrare le annotazioni al passaggio del mouse (come letture visibili solo al passaggio, popup con definizioni, evidenziazioni o sottotitoli sfocati). Tocca un'altra parola per passare a quella, oppure tocca di nuovo o fuori dal sottotitolo per chiudere.
- **Trascina la timeline** nei controlli in basso per scorrere con un'anteprima dell'orario in tempo reale (la ricerca avviene al rilascio).
- **Trascina o ridimensiona la maschera di sfocatura** con il touch quando è attiva la sfocatura dei sottotitoli incorporati.

### Overlay mobile {#mobile-overlay}

La pillola dell'overlay mobile appare in cima al video quando la riproduzione è in pausa (o durante la registrazione).

- **Scorri verso l'alto o verso il basso** sull'indicatore centrale per passare tra tre modalità:
    1. **Orario corrente** (`0:00`)
    2. **Offset dei sottotitoli** (`±0.00`)
    3. **Velocità di riproduzione** (`×1.00`)
- **Tocca l'indicatore dell'offset o della velocità di riproduzione** per digitare un valore preciso.
- **Tocca `<` o `>`** accanto all'indicatore:
    - In modalità **orario**, spostati al sottotitolo precedente o successivo (oppure dell'intervallo di [ricerca](../reference/settings.md#seek-interval-seconds) configurato se non è caricato alcun sottotitolo).
    - In modalità **offset dei sottotitoli**, regola l'offset per allineare il sottotitolo precedente o successivo all'orario corrente.
    - In modalità **velocità di riproduzione**, diminuisci o aumenta la velocità in base all'[incremento di regolazione della velocità di riproduzione](../reference/settings.md#playback-speed-adjust-step) configurato.
- **Tieni premuto `<` o `>`** per regolare ripetutamente l'offset dei sottotitoli di ±100 ms (in modalità offset) o la velocità di riproduzione in base all'[incremento di regolazione della velocità di riproduzione](../reference/settings.md#playback-speed-adjust-step) configurato (in modalità velocità).
- **Pulsanti di azione** sulla pillola:
    - **Estrai / Registra**: tocca per estrarre il sottotitolo corrente (oppure avviare/interrompere la registrazione manuale quando non sono caricati sottotitoli o durante la registrazione). **Tieni premuto** per aprire il menu di acquisizione (**Avvia registrazione** anche se sono caricati sottotitoli, **Copia** il sottotitolo corrente e **Screenshot** per sostituire lo screenshot dell'ultima scheda estratta con il fotogramma corrente).
    - **Sottotitoli**: tocca per attivare o disattivare tutti i sottotitoli. Se sono caricate più tracce, **tieni premuto** per attivare o disattivare singole tracce di sottotitoli video.
    - **Modalità di riproduzione e ricette**: tocca per passare da una modalità di riproduzione o ricetta all'altra.
    - **Stato della parola** (appare dopo aver toccato una parola su una traccia con [**Attivare la raccolta di parole dai sottotitoli**](../reference/settings.md#enable-word-collection-from-subtitles) attivo): tocca l'icona del tag per impostare lo stato della parola o attivare/disattivare **Ignorato**.

### Elenco dei sottotitoli {#subtitle-list}

In verticale, l'elenco dei sottotitoli si trova sotto il video; in orizzontale, accanto al video. In entrambi gli orientamenti può essere mostrato o nascosto dai controlli video.

- **Tocca un sottotitolo** per raggiungerlo. Toccando una parola vengono mostrate le sue annotazioni al passaggio del puntatore. Se [**Attivare la raccolta di parole dai sottotitoli**](../reference/settings.md#enable-word-collection-from-subtitles) è attivo, appare anche un pulsante con tag nell'angolo per impostarne lo stato o attivare/disattivare **Ignorato**. Tieni premuto con un dito per usare la selezione del testo nativa (per Copia o Cerca).
- **Tieni due dita** su una riga di sottotitoli per attivare la selezione multipla, quindi **tocca altre righe** per selezionarle o deselezionarle mentre scorri normalmente con un dito. Tocca **Estrai** nella barra superiore per estrarre insieme l'intervallo selezionato oppure **Annulla** (o deseleziona l'ultima riga) per uscire.
- **Trascina con tre dita** in qualsiasi punto dell'elenco (o trascinane il bordo) per ridimensionarlo (su o giù in verticale, a sinistra o a destra in orizzontale). In verticale, il trascinamento aggancia l'altezza a quella proporzionata al video, ma permette comunque di regolarla in entrambe le direzioni; in orizzontale, la riduzione si arresta quando il video è allineato al display.
- **Tieni tre dita** sull'elenco dei sottotitoli per aprire la barra di ricerca **Trova** (l'equivalente touch di `Ctrl+F` / `Cmd+F`).

## Collegarsi ad AnkiConnect e Yomitan su un PC {#connecting-to-pc}

Su Android puoi eseguire [AnkiConnect Android](#anki-integration) direttamente sul dispositivo. Se non funziona, preferisci estrarre le schede nel tuo Anki desktop, usi iOS o vuoi il supporto alle [annotazioni](./annotation.md) tramite [yomitan-api](https://github.com/yomidevs/yomitan-api), puoi collegare asbplayer mobile ad AnkiConnect e a `yomitan-api` in esecuzione sul PC.

Il modo più semplice e affidabile per farlo è usare [Tailscale](https://tailscale.com/). È gratuito per uso personale, funziona in modo affidabile sia a casa sia da remoto, fornisce automaticamente HTTPS ed è molto più sicuro che esporre direttamente le porte locali.

1. Installa Tailscale e accedi sia sul PC sia sul dispositivo mobile, quindi abilita i certificati HTTPS nella console di amministrazione di Tailscale.
2. Sul PC, esponi AnkiConnect (`8765`) e, facoltativamente, `yomitan-api` (`19633`) tramite HTTPS sulla tailnet:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (per le annotazioni)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Sul dispositivo mobile (con Tailscale connesso), apri le impostazioni di asbplayer e imposta [**URL AnkiConnect**](../reference/settings.md#ankiconnect-url) e [**URL API Yomitan**](../reference/settings.md#yomitan-api-url) sugli URL `https://<machine>.<tailnet>.ts.net:8765` e `:19633` mostrati da `tailscale serve`.
4. Configura Tailscale sul PC in modalità non presidiata, così continuerà a funzionare automaticamente all'avvio. Ricorda che **Anki** deve essere aperto per AnkiConnect e il **browser desktop** deve essere in esecuzione per `yomitan-api`.

:::note
Collegarsi direttamente senza uno strumento come Tailscale (ad esempio usando un IP di rete locale) richiede configurazioni aggiuntive, non funziona da remoto senza l'inoltro delle porte e può essere bloccato dalle regole sui contenuti misti del browser, poiché il sito di asbplayer usa HTTPS.
:::

## Android {#android}

Le estensioni del browser e AnkiConnect Android sono specifici per i dispositivi Android.

### Estensione {#extension}

:::warning
**Molte funzionalità non sono disponibili**: il **pannello laterale**, gli **screenshot** e l'**interfaccia WebSocket**. Consulta la sezione [compatibilità](../compatibility.md#browsers-and-features) per una tabella delle funzionalità supportate e non supportate in ciascun browser.
:::

Come sul sito web, il modo principale per usare l'estensione di asbplayer è tramite l'**interfaccia sovrapposta**. Il pannello laterale non è disponibile, quindi **i sottotitoli si caricano selezionando il pulsante di asbplayer dal menu delle estensioni del browser**. Una tastiera (Bluetooth) non è necessaria, ma può essere molto utile se preferisci usare le [scorciatoie da tastiera](../reference/settings.md#keyboard-shortcuts) con l'estensione.

Di seguito sono elencati i browser Android su cui è possibile installare asbplayer.

#### Firefox per Android {#firefox-for-android}

Installa asbplayer dalla <a href={project.extension.firefoxAndroid.storeUrl}>pagina AMO</a>. Firefox per Android ha le stesse limitazioni di Firefox: non è possibile registrare l'audio da flussi protetti da DRM.

#### Edge Canary {#edge-canary}

Edge Canary è un altro browser mobile basato su Chromium che può eseguire estensioni. Al momento della stesura, asbplayer su Edge Canary non supporta la registrazione audio.
Per installare asbplayer su Edge Canary:

1. Scarica il file `crx` di asbplayer dalla <a href={`${project.urls.repo}/releases/latest`}>pagina delle release</a>.
2. Se non l'hai già fatto, attiva la modalità sviluppatore nelle impostazioni di Edge Canary: apri "Informazioni su Microsoft Edge" e tocca più volte la stringa della versione della build.
3. In **Opzioni sviluppatore**, tocca **Installazione estensione tramite crx** e seleziona il file `crx` appena scaricato.

#### Kiwi Browser (non più sviluppato) {#kiwi-browser-discontinued}

Kiwi Browser è un browser mobile basato su Chromium che può eseguire estensioni. Il suo sviluppo è stato interrotto e l'unico modo per installarlo è dalla [pagina GitHub](https://github.com/kiwibrowser/src.next/releases). Dopo aver installato Kiwi Browser, puoi installare asbplayer dal <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a>.

### Integrazione con Anki {#anki-integration}

Installa [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) per integrare Anki localmente sul dispositivo oppure consulta [Collegarsi ad AnkiConnect e Yomitan su un PC](#connecting-to-pc) se preferisci collegarti ad Anki desktop.
