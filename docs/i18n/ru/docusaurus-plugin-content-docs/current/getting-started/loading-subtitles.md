---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Загрузка субтитров {#loading-subtitles}

Чтобы начать пользоваться asbplayer, сначала загрузите субтитры к видео.

## Потоковое видео {#streaming-video}

1. Установите расширение из <a href={project.extension.chrome.storeUrl}>интернет-магазина Google</a> для браузеров на Chromium, из <a href={project.extension.firefox.storeUrl}>магазина дополнений Mozilla</a> для Firefox или со <a href={`${project.urls.repo}/releases/latest`}>страницы релизов GitHub</a>.

    :::warning
    В Firefox доступны не все функции asbplayer. См. раздел [Совместимость](../compatibility.md#extension).  
    :::

2. Нажмите значок 🧩 на панели инструментов браузера → asbplayer → **Боковая панель**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="Всплывающее окно asbplayer, открытое с панели инструментов браузера; показана подсказка кнопки Боковая панель"
        />
    </div>

3. Нажмите **Загрузить субтитры**, чтобы загрузить их к любому видео на текущей странице.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="Боковая панель asbplayer с выбранной кнопкой Загрузить субтитры"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="Окно субтитров asbplayer поверх видео с выбранной обнаруженной дорожкой субтитров"
        width={460}
    />
</div>

### Android {#android}

См. [руководство по Android](../guides/mobile.md#android).

## Видеофайлы {#video-files}

1. Откройте <a href={project.urls.app}>сайт</a>.
2. Перетащите на сайт видеофайлы и файлы субтитров.
