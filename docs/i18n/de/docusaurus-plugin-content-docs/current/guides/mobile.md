---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android und iOS {#mobile}

Die Nutzung ist zwar eingeschränkter als auf einem Desktop, asbplayer lässt sich aber auch auf Android- und iOS-Geräten verwenden.

## Website {#website}

Die <a href={project.urls.app}>Website</a> kann sowohl auf Android als auch auf iOS verwendet werden. Auf Mobilgeräten wird die **Overlay-Benutzeroberfläche** bei pausiertem Video oben im Bild angezeigt. Dazu kommen Touchgesten für Wiedergabe und Suche.

Die Website lässt sich als progressive Web-App für die Offline-Nutzung zum Startbildschirm hinzufügen. Informationen zur PWA-Einrichtung findest du unter [Als App installieren (offline)](./install-as-app.md#add-to-home-screen).

:::note
Safari unter iOS unterstützt keine dauerhaften Verweise auf lokale Dateien (die File System Access API). **Letzte Sitzung wiederherstellen** kann lokale Videodateien nach dem Schließen der App deshalb nicht automatisch erneut öffnen. Wähle die Videodatei beim Start einer neuen Sitzung in der Dateien-App erneut aus.
:::

### Mediensteuerung und Wiedergabe im Hintergrund {#media-controls}

Das Video erscheint in der Mediensteuerung deines Geräts, etwa auf dem Sperrbildschirm, im Kontrollzentrum unter iOS oder in der Medienbenachrichtigung unter Android, mit seinem Titel und einem Bild aus dem Video. Von dort kannst du abspielen, pausieren, die Wiedergabeposition frei verschieben und mit dem eingestellten [Suchintervall](../reference/settings.md#seek-interval-seconds) vor- und zurückspulen. Die Wiedergabe läuft weiter, wenn du zu einer anderen App wechselst oder den Bildschirm sperrst.

:::note
Unter iOS funktioniert die Wiedergabe über die Mediensteuerung im Hintergrund nicht mehr, sobald das Video länger als ein paar Sekunden pausiert war – egal, ob du es in der App oder über die Mediensteuerung pausiert hast. Die Mediensteuerung zeigt die Wiedergabe an, aber es gibt keinen Ton und das Video läuft nicht weiter. Öffne die App, pausiere und starte dann die Wiedergabe erneut, um fortzufahren. Dies ist ein [WebKit-Fehler](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Bild-in-Bild {#picture-in-picture}

Wenn der Browser es unterstützt, zeigen die unteren Steuerelemente eine **PiP**-Schaltfläche, die das Video in ein schwebendes Fenster verschiebt, sodass du weiter zuschauen kannst, während du andere Apps verwendest.

### Videogesten {#video-gestures}

- **Einmal tippen** auf das Video (oder den Letterbox-Bereich), um die Wiedergabe zu starten oder anzuhalten.
- **Links oder rechts zweimal tippen** (in den äußeren 35 % des Bildschirms), um ohne Unterbrechung der Wiedergabe um das konfigurierte [Suchintervall](../reference/settings.md#seek-interval-seconds) zurück- oder vorzuspulen. Weitere schnelle Tippbewegungen auf derselben Seite werden fortlaufend addiert.
- **Nach links oder rechts wischen**, um zum Anfang des vorherigen (Wischbewegung nach links) oder nächsten (Wischbewegung nach rechts) Untertitels zu springen.
- **Einen Untertitel oder ein Wort antippen**, um beim Überfahren angezeigte Annotationen einzublenden (etwa Lesungen, Glossar-Popups, Hervorhebungen oder verschwommene Untertitel). Tippe ein anderes Wort an, um zu wechseln. Zum Schließen tippe erneut oder außerhalb des Untertitels.
- **Die Zeitleiste** in den unteren Steuerelementen ziehen, um mit einer Live-Zeitstempelvorschau zu suchen (die Suche erfolgt beim Loslassen).
- **Die Unschärfemaske** bei aktiviertem Hardsub-Unschärfeeffekt per Touch verschieben oder ihre Größe ändern.

### Mobiles Overlay {#mobile-overlay}

Die mobile Overlay-Leiste erscheint oben im Video, wenn die Wiedergabe pausiert ist (oder während einer Aufnahme).

- **Auf der mittleren Anzeige nach oben oder unten wischen**, um zwischen drei Modi zu wechseln:
    1. **Aktueller Zeitstempel** (`0:00`)
    2. **Untertitelversatz** (`±0.00`)
    3. **Wiedergabegeschwindigkeit** (`×1.00`)
- **Die Anzeige für Versatz oder Wiedergabegeschwindigkeit antippen**, um einen genauen Wert einzugeben.
- **`<` oder `>` neben der Anzeige antippen**:
    - Im Modus **Zeitstempel** zum vorherigen oder nächsten Untertitel springen (oder um das eingestellte [Suchintervall](../reference/settings.md#seek-interval-seconds), wenn keine Untertitel geladen sind).
    - Im Modus **Untertitelversatz** den Versatz anpassen, damit der vorherige oder nächste Untertitel mit dem aktuellen Zeitstempel übereinstimmt.
    - Im Modus **Wiedergabegeschwindigkeit** die Geschwindigkeit um den konfigurierten [Anpassungsschritt für die Wiedergabegeschwindigkeit](../reference/settings.md#playback-speed-adjust-step) verringern oder erhöhen.
- **`<` oder `>` gedrückt halten**, um den Untertitelversatz wiederholt um ±100 ms (im Versatzmodus) oder die Wiedergabegeschwindigkeit um den konfigurierten [Anpassungsschritt für die Wiedergabegeschwindigkeit](../reference/settings.md#playback-speed-adjust-step) (im Geschwindigkeitsmodus) anzupassen.
- **Aktionsschaltflächen** auf der Leiste:
    - **Lernen / Aufnehmen**: Tippe, um den aktuellen Untertitel als Karte zu erstellen (oder die manuelle Aufnahme zu starten bzw. zu beenden, wenn keine Untertitel geladen sind oder bereits aufgenommen wird). **Gedrückt halten**, um das Aufnahmemenü zu öffnen (**Aufnahme starten**, auch wenn Untertitel geladen sind, den aktuellen Untertitel **Kopieren** und mit **Screenshot** das Bild der zuletzt erstellten Karte durch das aktuelle Bild ersetzen).
    - **Untertitel**: Tippe, um alle Untertitel ein- oder auszuschalten. Wenn mehrere Spuren geladen sind, kannst du mit **gedrückt halten** einzelne Video-Untertitelspuren ein- oder ausschalten.
    - **Wiedergabemodi und Rezepte**: Tippe, um zwischen Wiedergabemodi und Rezepten zu wechseln.
    - **Wortstatus** (erscheint nach dem Antippen eines Wortes auf einer Spur, für die [**Wörtererfassung aus Untertiteln aktivieren**](../reference/settings.md#enable-word-collection-from-subtitles) aktiviert ist): Tippe auf das Tag-Symbol, um den Wortstatus zu setzen oder **Ignoriert** ein- bzw. auszuschalten.

### Untertitelliste {#subtitle-list}

Im Hochformat wird die Untertitelliste unter dem Video angezeigt, im Querformat daneben. In beiden Ausrichtungen lässt sie sich über die Videosteuerung ein- und ausblenden.

- **Einen Untertitel antippen**, um dorthin zu springen. Beim Antippen eines Wortes werden die Hover-Annotationen eingeblendet. Wenn [**Wörtererfassung aus Untertiteln aktivieren**](../reference/settings.md#enable-word-collection-from-subtitles) aktiviert ist, erscheint außerdem eine Tag-Schaltfläche in der Ecke, mit der du den Status festlegen oder **Ignoriert** umschalten kannst. Mit einem langen Druck und einem Finger bleibt die native Textauswahl verfügbar (zum Kopieren oder Nachschlagen).
- **Eine Untertitelzeile mit zwei Fingern gedrückt halten**, um den Mehrfachauswahlmodus zu öffnen. Tippe dann auf **weitere Zeilen**, um sie auszuwählen oder abzuwählen, während du normal mit einem Finger scrollst. Tippe in der oberen Leiste auf **Karte erstellen**, um den ausgewählten Bereich gemeinsam als Karten zu erstellen, oder auf **Abbrechen** (oder wähle die letzte Zeile ab), um den Modus zu verlassen.
- **Mit drei Fingern** an einer beliebigen Stelle der Untertitelliste ziehen (oder ihren Rand ziehen), um sie zu verkleinern oder zu vergrößern: im Hochformat nach oben oder unten, im Querformat nach links oder rechts. Im Hochformat rastet die Liste bei einer Höhe ein, die dem Seitenverhältnis entspricht, lässt sich aber in beide Richtungen weiter anpassen. Im Querformat endet das Verkleinern, sobald das Video bündig mit dem Bildschirm abschließt.
- **Drei Finger auf der Untertitelliste gedrückt halten**, um die Suchleiste **Suchen** zu öffnen (das Touch-Pendant zu `Ctrl+F` / `Cmd+F`).

## AnkiConnect und Yomitan auf einem PC verbinden {#connecting-to-pc}

Unter Android kannst du [AnkiConnect Android](#anki-integration) direkt auf deinem Gerät ausführen. Falls das nicht funktioniert, du deine Karten lieber mit Anki auf dem Desktop erstellst, iOS verwendest oder [Annotationen](./annotation.md) über [yomitan-api](https://github.com/yomidevs/yomitan-api) nutzen möchtest, kannst du das mobile asbplayer mit AnkiConnect und `yomitan-api` auf deinem PC verbinden.

Am einfachsten und zuverlässigsten funktioniert das mit [Tailscale](https://tailscale.com/). Es ist für den privaten Gebrauch kostenlos, funktioniert zu Hause und unterwegs zuverlässig, stellt automatisch HTTPS bereit und ist deutlich sicherer, als lokale Ports direkt freizugeben.

1. Installiere Tailscale und melde dich sowohl auf deinem PC als auch auf deinem Mobilgerät an. Aktiviere dann HTTPS-Zertifikate in der Tailscale-Administrationskonsole.
2. Gib auf deinem PC AnkiConnect (`8765`) und optional `yomitan-api` (`19633`) über HTTPS in deinem Tailnet frei:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (für Annotationen)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Öffne auf deinem Mobilgerät (mit verbundener Tailscale-Verbindung) die Einstellungen von asbplayer. Trage bei [**AnkiConnect-URL**](../reference/settings.md#ankiconnect-url) und [**Yomitan-API-URL**](../reference/settings.md#yomitan-api-url) die von `tailscale serve` ausgegebenen URLs `https://<machine>.<tailnet>.ts.net:8765` und `:19633` ein.
4. Richte Tailscale auf deinem PC im unbeaufsichtigten Modus ein, damit der Dienst beim Start automatisch weiterläuft. **Anki** muss für AnkiConnect geöffnet bleiben und dein **Desktopbrowser** für `yomitan-api` laufen.

:::note
Eine direkte Verbindung ohne ein Tool wie Tailscale (zum Beispiel über eine lokale LAN-IP-Adresse) erfordert zusätzliche Einrichtung, funktioniert ohne Portweiterleitung nicht aus der Ferne und kann durch die Mixed-Content-Regeln des Browsers blockiert werden, da die asbplayer-Website HTTPS verwendet.
:::

## Android {#android}

Browser-Erweiterungen und AnkiConnect Android sind speziell für Android-Geräte vorgesehen.

### Erweiterung {#extension}

:::warning
**Viele Funktionen fehlen**: die **Seitenleiste**, **Screenshots** und die **WebSocket-Schnittstelle**. Eine Übersicht der unterstützten und nicht unterstützten Funktionen der einzelnen Browser findest du im Abschnitt [Kompatibilität](../compatibility.md#browsers-and-features).
:::

Wie auf der Website ist das **Overlay** die wichtigste Möglichkeit, mit der asbplayer-Erweiterung zu interagieren. Da die Seitenleiste fehlt, werden **Untertitel geladen, indem du im Erweiterungsmenü des Browsers die asbplayer-Schaltfläche auswählst**. Eine (Bluetooth-)Tastatur ist nicht erforderlich, aber sehr praktisch, wenn du lieber die [Tastenkombinationen](../reference/settings.md#keyboard-shortcuts) mit der Erweiterung verwendest.

Hier sind Android-Browser aufgeführt, auf denen asbplayer installiert werden kann.

#### Firefox für Android {#firefox-for-android}

Installiere asbplayer über die <a href={project.extension.firefoxAndroid.storeUrl}>AMO-Seite</a>. Firefox für Android hat dieselben Einschränkungen wie Firefox: Audioaufnahmen von DRM-geschützten Streams sind nicht möglich.

#### Edge Canary {#edge-canary}

Edge Canary ist ein weiterer Chromium-basierter Mobilbrowser, der Erweiterungen ausführen kann. Zum Zeitpunkt der Erstellung dieser Anleitung wird die Audioaufnahme von asbplayer in Edge Canary nicht unterstützt.
So installierst du asbplayer in Edge Canary:

1. Lade die `crx`-Datei von asbplayer von der <a href={`${project.urls.repo}/releases/latest`}>Versionsseite</a> herunter.
2. Aktiviere gegebenenfalls den Entwicklermodus in den Einstellungen von Edge Canary: Öffne „Über Microsoft Edge“ und tippe mehrmals auf die Buildversionsnummer.
3. Tippe unter **Entwickleroptionen** auf **Erweiterungsinstallation über crx** und wähle die heruntergeladene `crx`-Datei aus.

#### Kiwi Browser (eingestellt) {#kiwi-browser-discontinued}

Kiwi Browser ist ein Chromium-basierter Mobilbrowser, der Erweiterungen ausführen kann. Die Entwicklung wurde jedoch eingestellt. Installieren lässt sich der Browser nur noch über die [GitHub-Seite](https://github.com/kiwibrowser/src.next/releases). Anschließend kannst du asbplayer über den <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a> installieren.

### Anki-Integration {#anki-integration}

Installiere [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid), um Anki lokal auf dem Gerät zu verwenden. Wenn du dich lieber mit Anki auf dem Desktop verbindest, lies [AnkiConnect und Yomitan auf einem PC verbinden](#connecting-to-pc).
