---
sidebar_position: 1
---

import project from '@site/src/project';

# Annotation {#annotation}

asbplayer kann Untertitel annotieren, um dich beim Sprachenlernen zu unterstützen. Zu den Annotierungsfunktionen gehören:

- **Wortstil**: Farbe/Unterstreichung/Umrandung usw. basierend auf dem Status eines Wortes
    - Der Bekanntheitsstatus kann aus Anki und WaniKani bezogen und mit ihnen synchronisiert und/oder lokal in asbplayer nachverfolgt werden (enthält Import-/Exportfunktionen zum Einstieg in bekannte Wörter).
- **Wörtererfassung**: Wörter direkt in Untertiteln markieren und nachverfolgen
- **Leseannotation**: Lesungen oberhalb jedes Wortes oder basierend auf dem Status
- **Frequenzannotation**: Rangbasierte Häufigkeit unterhalb jedes Wortes oder basierend auf dem Status (erfordert mindestens ein rangbasiertes Häufigkeitswörterbuch)
- **Tonhöhenakzentannotation**: Akzentmuster auf Furigana- oder Kana-Wörtern (erfordert mindestens ein Tonhöhenakzentwörterbuch)
- **Glossarannotation**: Kurze Definitionen oder Erklärungen für jedes Wort
- **Statistiken und Verständnis**: Bietet Einblicke in deine bekannten Wörter für das aktuelle Medium.
- **Adaptive Wiedergabe**: Verwendet Wiedergabemodi und Annotationsdaten, um dein Lernerlebnis zu optimieren.
- **Wörterbrowser**: Lokale Wörter verwalten und aus externen Quellen synchronisierte Wörter anzeigen.
- **Viele weitere Funktionen in zukünftigen Versionen!**

:::info
Für die Annotation ist eine konfigurierte [Yomitan](https://yomitan.wiki/)-Instanz und [yomitan-api](https://github.com/yomidevs/yomitan-api) erforderlich.

Wenn du die **lokale Wörterdatenbank** verwendest, wird empfohlen, die asbplayer-Browsererweiterung zu installieren, damit dein Browser gespeicherte Wörter mit geringerer Wahrscheinlichkeit löscht. Wenn du die Erweiterung nicht installieren kannst, solltest du regelmäßig deine Einstellungen und/oder lokalen Wörter als Backup exportieren.
:::

## Einrichtung {#setup}

1. Öffne die asbplayer-**Einstellungen**.
2. Gehe zum Bereich **Annotation**.
3. Wähle die Spur aus, die du konfigurieren möchtest.
4. Konfiguriere die **Yomitan-URL** für diese Spur.
    - Du benötigst eine konfigurierte [Yomitan](https://yomitan.wiki/)-Instanz und [yomitan-api](https://github.com/yomidevs/yomitan-api).
    - Wenn die URL ungültig oder nicht erreichbar ist, zeigt asbplayer neben der Einstellung einen Fehler an.
    - Für Frequenzinformationen muss mindestens ein rangbasiertes Häufigkeitswörterbuch in deiner Yomitan-Instanz verfügbar sein.
5. (Anki-Nutzer) Konfiguriere, aus welchen Karten Informationen über bekannte Wörter bezogen werden
    - [`Anki-Decks`](../reference/settings.md#anki-decks) sollten normalerweise leer bleiben, um aus allen Decks zu beziehen; die Filterung nach den Feldern ist meist ausreichend.
    - [`Anki-Wortfelder`](../reference/settings.md#anki-word-fields) entsprechen dem Feld der Anki-Notiz, das nur das Zielwort enthält.
    - [`Anki-Satzfelder`](../reference/settings.md#anki-sentence-fields) sollten nur für Anki-Notizen ohne eigenes Wortfeld verwendet werden (z. B. Satzdecks). Diese Wörter werden als Fallback behandelt, wenn ein Wort nicht in den Anki-Wortfeldern vorhanden ist.
    - Um die Datenbank zu füllen, verwende [`Anki-Wörterdatenbank neu erstellen`](../reference/settings.md#re-build-anki-word-database), nachdem du diese Felder konfiguriert hast.
6. (WaniKani-Nutzer) Besuche [WaniKani > Settings > API Tokens](https://www.wanikani.com/settings/personal_access_tokens), um ein Token für asbplayer zu erstellen.
    - Gib im Feld `Token Description` `asbplayer` ein und lasse alle `Permissions` deaktiviert; asbplayer benötigt nur Lesezugriff auf dein WaniKani-Konto.
    - Klicke auf `Generate token` und kopiere das erzeugte Token in [`WaniKani-API-Token`](../reference/settings.md#wanikani-api-token).
    - Um die Datenbank zu füllen, verwende [`WaniKani-Wörterdatenbank neu erstellen`](../reference/settings.md#re-build-wanikani-word-database), nachdem du das API-Token konfiguriert hast.
7. Aktiviere die gewünschten Annotationsfunktionen (Stil, Lesung, Frequenz, Tonhöhenakzent usw.) für diese Spur. Passe weitere Einstellungen nach Bedarf an.
8. Ausführliche Erklärungen zu den einzelnen Optionen findest du im Abschnitt [Annotation](../reference/settings.md#annotation) der Einstellungsreferenz. Tastaturaktionen sind in der Gruppe [Annotation-Tastaturkürzel](../reference/settings.md#annotation-keyboard-shortcuts) aufgeführt.

## Fehlerbehebung {#troubleshooting}

Informationen zur Fehlerbehebung bei Annotationsproblemen findest du im Abschnitt [häufige Probleme](../common-issues.md#annotation) der Dokumentation. Wenn du dort keine Lösung findest, wende dich bitte an <a href={project.urls.discord}>Discord</a> oder reiche einen <a href={`${project.urls.repo}/issues`}>Fehlerbericht</a> mit ausführlichen Informationen zu deinem Problem und den Schritten zur Reproduktion ein.
