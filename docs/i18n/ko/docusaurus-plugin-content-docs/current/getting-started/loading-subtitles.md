---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# 자막 불러오기 {#loading-subtitles}

asbplayer를 사용하려면 먼저 동영상 소스에 자막을 불러와야 합니다.

## 스트리밍 동영상 {#streaming-video}

1. Chromium 기반 브라우저는 Google <a href={project.extension.chrome.storeUrl}>웹 스토어</a>에서, Firefox는 Mozilla <a href={project.extension.firefox.storeUrl}>부가 기능 스토어</a>에서 확장 프로그램을 설치하거나 <a href={`${project.urls.repo}/releases/latest`}>GitHub 릴리스</a>에서 설치하세요.

    :::warning
    Firefox에서는 asbplayer의 일부 기능을 사용할 수 없습니다. [호환성](../compatibility.md#extension) 섹션을 참조하세요.  
    :::

2. 브라우저 툴바의 🧩 아이콘을 클릭한 다음 asbplayer → **사이드 패널**을 선택하세요.

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="브라우저 툴바에서 연 asbplayer 팝업. 사이드 패널 버튼의 툴팁이 표시되어 있음"
        />
    </div>

3. **자막 불러오기**를 클릭하면 현재 페이지의 동영상에 자막을 불러올 수 있습니다.

<div style={{ display: 'flex', gap: 24, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
    <Screenshot
        src="/img/generated/side-panel-load-subtitles.png"
        alt="자막 불러오기 버튼을 선택한 asbplayer 사이드 패널"
        width={220}
    />
    <Screenshot
        src="/img/generated/subtitle-file-dialog.png"
        alt="동영상 위에 열린 asbplayer 자막 대화상자. 감지된 자막 트랙이 선택되어 있음"
        width={460}
    />
</div>

### Android {#android}

[Android 가이드](../guides/mobile.md#android)를 참조하세요.

## 동영상 파일 {#video-files}

1. <a href={project.urls.app}>웹사이트</a>를 여세요.
2. 동영상 파일과 자막 파일을 웹사이트로 끌어다 놓으세요.
