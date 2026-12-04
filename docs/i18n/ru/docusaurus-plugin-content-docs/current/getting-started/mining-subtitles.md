---
sidebar_position: 2
---

import project, { ankiConnectUrl, appOrigin } from '@site/src/project';
import CodeBlock from '@theme/CodeBlock';

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import SpotlightScreenshot from '@site/src/components/SpotlightScreenshot';
import miningPlayerSpotlight from '@site/src/generated/mining-player-spotlight.json';

# Майнинг субтитров {#mining-subtitles}

**Майнинг предложений** — создание карточек по предложениям. asbplayer позволяет создавать качественные карточки с предложениями, объединяя видео, аудио и субтитры. asbplayer интегрируется с **Anki** — популярным приложением для карточек.

## Настройка Anki {#setup-anki}

1. Установите [Anki](https://apps.ankiweb.net/).
2. Добавьте в Anki [AnkiConnect](https://ankiweb.net/shared/info/2055492159).
3. Если вы майните по видеофайлам, добавьте <code>{appOrigin}</code> в `webCorsOriginList` в настройках AnkiConnect:

   <CodeBlock language="json">{JSON.stringify({
     webCorsOriginList: ['http://localhost', appOrigin],
   }, null, 2)}</CodeBlock>

   :::warning
   В настройках AnkiConnect используется формат JSON: каждый элемент `webCorsOriginList`, кроме последнего, должен заканчиваться запятой (`,`), а после последнего элемента запятую ставить нельзя.
   :::

4. Добавьте **колоду**.
5. Добавьте **тип заметки**.
   Рекомендуем создать собственный тип заметки или использовать готовый. Чтобы быстро начать, выполните следующие действия и создайте простой тип заметки:
   1. Нажмите Инструменты → Управление типами заметок.
   2. Добавьте тип заметки «Основная».
   3. Настройте **Поля**:
      - Предложение
      - Слово
      - Определение
      - Изображение
      - Аудио
      - Источник
      - URL
   4. Настройте **Карточку**:
      - Лицевая сторона:
        ```
        {{Sentence}}
        ```
      - Оборотная сторона:
        ```
        {{FrontSide}}
        <hr id=answer>
        {{Definition}}
        <p/>
        <div class="image">
        {{Image}}
        </div>
        <p/>
        {{Audio}}
        <p/>
        {{Source}}
        <p/>
        {{URL}}
        ```

## Настройка asbplayer {#configure-asbplayer}

1. Откройте <a href={new URL('?view=settings', project.urls.app).href}>настройки asbplayer</a>.
2. Задайте [**URL Anki Connect**](../reference/settings.md#ankiconnect-url), соответствующий значениям `webBindAddress` и `webBindPort` в настройках AnkiConnect (по умолчанию — <code>{ankiConnectUrl}</code>). Если настроен `apiKey`, задайте и [**ключ API Anki Connect**](../reference/settings.md#ankiconnect-api-key).
3. Выберите созданные **колоду** и **тип заметки**.
4. Для каждого поля — **Предложение**, **Определение**, **Слово**, **Аудио**, **Изображение**, **Источник** и **URL** — выберите соответствующее поле типа заметки.

## Установка словарного приложения {#install-a-dictionary-app}

В asbplayer нет встроенного словаря. Рекомендуем установить словарное приложение, чтобы проще заполнять поле **Определение** в карточках. Вот несколько популярных вариантов:

- [Yomitan](https://yomitan.wiki/) — расширение браузера, позволяющее находить слова при наведении на них. Изначально оно было создано для японского языка, но теперь начинает поддерживать и другие языки.
- [VocabSieve](https://docs.freelanguagetools.org/) — отдельное приложение для изучения языков с поддержкой европейских языков.

## Майнинг субтитров {#mine-subtitles}

1. [Загрузите субтитры](./loading-subtitles.md) к любому видео.
2. Нажмите кнопку **Майнить субтитр** <NoteAddIcon />.

<div style={{ marginBottom: 24 }}>
    <SpotlightScreenshot
        src="/img/generated/mining-player.png"
        alt="The asbplayer player in theater mode with a subtitle row's Mine button highlighted"
        width={640}
        spotlight={miningPlayerSpotlight}
    />
</div>
3. Заполните появившийся диалог и нажмите **Экспортировать**.

<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 32 }}>
    <Screenshot
        src="/img/generated/mining-dialog.png"
        alt="The Anki export dialog with the mined sentence, definition, image thumbnail, and audio"
        width={400}
    />
    <div style={{ position: 'relative', display: 'inline-block' }}>
        <Screenshot
            src="/img/generated/anki-card.png"
            alt="The resulting Anki card showing the sentence, definition, image, audio, source, and URL"
            width={400}
        />
        <img
            src="/img/anki-logo.svg"
            alt="Anki"
            height={28}
            style={{
                position: 'absolute',
                top: -10,
                left: -10,
                padding: 3,
                background: '#ffffff',
                borderRadius: 8,
                boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
            }}
        />
    </div>
</div>
