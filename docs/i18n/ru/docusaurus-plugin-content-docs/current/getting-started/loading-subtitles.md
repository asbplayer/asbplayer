---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Загрузка субтитров {#loading-subtitles}

Первый шаг при использовании asbplayer — загрузить субтитры к видео.

## Потоковое видео {#streaming-video}

1. Установите расширение из <a href={project.extension.chrome.storeUrl}>интернет-магазина Google</a> для браузеров на основе Chromium, из <a href={project.extension.firefox.storeUrl}>магазина дополнений Mozilla</a> для Firefox или из <a href={`${project.urls.repo}/releases/latest`}>релиза на GitHub</a>.

    :::warning
    В Firefox asbplayer доступен не со всеми функциями. См. раздел [Совместимость](../compatibility.md#extension).
    :::

2. Нажмите значок 🧩 на панели инструментов браузера → asbplayer → **Открыть боковую панель**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Нажмите **Загрузить субтитры**, чтобы загрузить субтитры для любого видео на текущей странице.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="The asbplayer side panel with the Load Subtitles button selected"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="The asbplayer subtitle dialog opened over a video, with a detected subtitle track selected"
        width={460}
    />
</div>

### Android {#android}

См. [руководство по Android](../guides/mobile.md#android).

## Видеофайлы {#video-files}

1. Откройте <a href={project.urls.app}>сайт</a>.
2. Перетащите видеофайлы и файлы субтитров на страницу сайта.
