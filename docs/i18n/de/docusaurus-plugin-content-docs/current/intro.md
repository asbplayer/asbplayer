---
sidebar_position: 1
---

import project from '@site/src/project';

# Was ist asbplayer? {#what-is-asbplayer}

## Ein Assistent zum Sprachenlernen {#a-language-learning-assistant}

**asbplayer** ist ein Assistent zum Sprachenlernen, der das Lernen mit untertitelten Videos erleichtert. Der ursprüngliche Autor entwickelte ihn für sich selbst, um mithilfe von [AJATT](https://tatsumoto-ren.github.io/blog/whats-ajatt.html) Japanisch zu lernen. Anschließend wurde asbplayer in der japanischen [Refold](https://refold.la/)-Lerngemeinschaft als Tool für **Sentence Mining** und **Untertitel** bekannt. Der Funktionsumfang von asbplayer wächst stetig. Mit asbplayer können Sie:

- **Hochwertige Multimedia-Lernkarten ganz einfach erstellen** – aus Videos mit Untertiteln.
- **Textauswählbare Untertitel für die meisten Videoquellen laden**, auch für Streaming-Quellen. Sie können **automatisch erkannte Untertitel** bei beliebten Streamingdiensten wie Netflix und YouTube oder eigene **Untertiteldateien** verwenden. Ein allgemeiner Ersatzalgorithmus erkennt Untertitel bei 85 % aller anderen Streamingdienste.
- **Untertitel mit einer navigierbaren Untertitelliste durchsuchen**.
- Über anpassbare [Tastaturkürzel](./reference/settings.md#keyboard-shortcuts) auf die meisten Funktionen von asbplayer zugreifen.
- Das Sprachenlernen mit **Wiedergabemodi** optimieren, zum Beispiel:
    - **Verdichtete Wiedergabe**: Überspringt Videobereiche ohne Untertitel.
    - **Vorspulwiedergabe**: Spult in Videobereichen ohne Untertitel vor.
    - **Automatische Pause**: Pausiert automatisch am Anfang oder Ende jedes Untertitels.
    - **Wiederholen**: Wiederholt Untertitel automatisch unbegrenzt oder eine festgelegte Anzahl von Malen.
- Mit anpassbaren [Rezepten](./guides/recipes.md) Immersionsvorgaben erstellen und importieren, die die umfangreichen Wiedergabefunktionen von asbplayer nutzen.
- **Mit externen Browsererweiterungen integrieren** – über die [externe API](./reference/external-api.md) der Erweiterung.
- Untertitel mithilfe von Tools wie [Yomitan](https://yomitan.wiki/) **annotieren**:
    - **Wortgestaltung** (Farbe, Unterstreichung, Umriss usw.) anhand des Wortstatus (nicht erfasst, unbekannt, im Lernprozess usw.), synchronisiert mit Anki und WaniKani und/oder lokal in asbplayer gespeichert.
    - **Lesehilfen**: Lesungen über jedem Wort oder abhängig vom Status anzeigen.
    - **Akzentannotation**, etwa Tonhöhenakzent.
    - **Häufigkeitsannotation**: Rangbasierte Häufigkeit unter jedem Wort oder abhängig vom Status anzeigen.
    - **Definitionsannotation**: Eine kurze Definition oder Erklärung des Wortes anzeigen.
    - **Statistiken und Sprachverständnis** zu den Wörtern, die Sie im aktuellen Medium kennen.
    - **Adaptive Wiedergabe**, die Wiedergabemodi und Annotationsdaten nutzt, um das Lernerlebnis zu optimieren.
    - Einen **Wörterbrowser** verwenden, um lokale Wörter zu verwalten und mit externen Quellen synchronisierte Wörter anzusehen.
    - Viele weitere Funktionen in zukünftigen Versionen nutzen. Geplant sind unter anderem:
        - **Automatisches Mining** von Wörtern, die nicht erfasst, unbekannt oder im Lernprozess sind.
        - **Umfangreiche Anki-Kartenerstellung**, um hochwertige Lernkarten aus annotierten Untertiteln zu erstellen.
        - **Statistiken und Sprachverständnis** zu den Wörtern, die Sie medienübergreifend kennen.

## Eine Website und Browsererweiterung {#a-website-and-browser-extension}

Damit asbplayer möglichst vielen Menschen zur Verfügung steht, gibt es ihn in zwei Formen: als <a href={project.urls.app}>Website</a> für lokale Videodateien und als <a href={project.extension.chrome.storeUrl}>Browsererweiterung</a> für Streaming-Videos. Keine der beiden Formen setzt die andere voraus. Zusammen sorgen sie jedoch für ein möglichst nahtloses asbplayer-Erlebnis.

## Warum asbplayer verwenden? {#why-use-asbplayer}

- Sie möchten Videos mit textauswählbaren Untertiteln ansehen.
- Sie möchten aus Videos und Untertiteln hochwertige Multimedia-Lernkarten erstellen.
- Sie verwenden unbekannte Videoquellen, die von ähnlichen Tools nicht unterstützt werden.
- Sie kommen mit technischen Hilfsmitteln zurecht. Wahrscheinlich müssen Sie asbplayer für ein vollständiges Werkzeugset zum Sprachenlernen mit anderen Tools wie einer Wörterbuch-App kombinieren.
- Sie möchten kein Geld ausgeben. asbplayer ist kostenlos und quelloffen.
