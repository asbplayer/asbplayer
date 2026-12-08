---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 자막 불러오기 {#loading-subtitles}

asbplayer를 사용하려면 먼저 동영상에 자막을 불러와야 합니다.

## 스트리밍 동영상 {#streaming-video}

1. Chromium 기반 브라우저용 Google <a href={project.extension.chrome.storeUrl}>웹 스토어</a>, Firefox용 Mozilla <a href={project.extension.firefox.storeUrl}>부가 기능 스토어</a> 또는 <a href={`${project.urls.repo}/releases/latest`}>GitHub 릴리스</a>에서 확장 프로그램을 설치하세요.

    :::warning
    Firefox에서는 asbplayer의 일부 기능을 사용할 수 없습니다. [호환성](../compatibility.md#extension) 섹션을 참조하세요.
    :::

2. 브라우저 툴바의 🧩 아이콘을 클릭하고 → asbplayer → **사이드 패널 열기**를 선택하세요.

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. 현재 페이지의 동영상에 자막을 불러오려면 **자막 불러오기**를 클릭하세요.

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

자세한 내용은 [Android 안내](../guides/mobile.md#android)를 참고하세요.

## 동영상 파일 {#video-files}

1. <a href={project.urls.app}>웹사이트</a>를 엽니다.
2. 동영상 파일과 자막 파일을 웹사이트에 끌어다 놓습니다.
