---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android 및 iOS {#mobile}

데스크톱보다 사용 환경이 제한적이지만 Android와 iOS 기기에서도 asbplayer를 사용할 수 있습니다.

## 웹사이트 {#website}

<a href={project.urls.app}>웹사이트</a>는 Android와 iOS 모두에서 사용할 수 있습니다. 모바일 기기에서는 동영상을 일시 정지할 때 동영상 상단에 **오버레이 UI**가 표시되며, 재생과 탐색에 터치 동작을 사용할 수 있습니다.

웹사이트를 프로그레시브 웹 앱으로 홈 화면에 설치하면 오프라인에서도 사용할 수 있습니다. PWA 설정은 [앱으로 설치하기(오프라인)](./install-as-app.md#add-to-home-screen)를 참조하세요.

:::note
iOS Safari는 로컬 파일 핸들을 유지하는 기능(File System Access API)을 지원하지 않습니다. 따라서 앱을 닫은 뒤 **마지막 세션 복원**으로 로컬 동영상 파일을 자동으로 다시 열 수 없습니다. 새 세션을 시작할 때 파일 앱에서 동영상 파일을 다시 선택하세요.
:::

### 미디어 컨트롤 및 백그라운드 재생 {#media-controls}

동영상은 잠금 화면, iOS의 제어 센터, Android의 미디어 알림 등 기기의 미디어 컨트롤에 제목과 동영상 프레임과 함께 표시됩니다. 여기서 재생, 일시 정지, 재생 위치 드래그를 하고 설정된 [탐색 간격](../reference/settings.md#seek-interval-seconds)만큼 앞뒤로 이동할 수 있습니다. 다른 앱으로 전환하거나 화면을 잠가도 재생이 계속됩니다.

:::note
iOS에서는 앱이 백그라운드에 있는 동안 미디어 컨트롤에서 재생하는 것이 동영상을 몇 초 넘게 일시 정지한 뒤에는 작동하지 않습니다. 앱에서 일시 정지했든 미디어 컨트롤에서 일시 정지했든 마찬가지입니다. 미디어 컨트롤에는 재생 중으로 표시되지만 소리가 나지 않고 동영상도 진행되지 않습니다. 앱을 열고 일시 정지한 다음 다시 재생하면 계속할 수 있습니다. 이는 [WebKit 버그](https://bugs.webkit.org/show_bug.cgi?id=243258)입니다.
:::

### 화면 속 화면 {#picture-in-picture}

브라우저가 지원하면 하단 컨트롤에 **PiP** 버튼이 표시되어 동영상이 떠 있는 창으로 이동하므로 다른 앱을 사용하면서 계속 시청할 수 있습니다.

### 동영상 동작 {#video-gestures}

- 동영상(또는 레터박스 영역)을 **한 번 탭**하면 재생과 일시 정지가 전환됩니다.
- 화면 바깥쪽 35% 영역을 **왼쪽이나 오른쪽에서 두 번 탭**하면 재생을 멈추지 않고 설정한 [탐색 간격](../reference/settings.md#seek-interval-seconds)만큼 뒤로 또는 앞으로 이동합니다. 같은 쪽을 빠르게 여러 번 탭하면 이동 간격이 계속 누적됩니다.
- **왼쪽이나 오른쪽으로 스와이프**하면 이전 자막(왼쪽으로 스와이프) 또는 다음 자막(오른쪽으로 스와이프)의 시작 지점으로 이동합니다.
- **자막이나 단어를 탭**하면 마우스 오버 주석(마우스를 올렸을 때만 표시되는 읽기, 뜻 팝업, 강조 표시, 흐린 자막 등)이 나타납니다. 다른 단어를 탭해 전환하거나, 다시 탭하거나 자막 바깥을 탭해 닫으세요.
- 하단 컨트롤의 **타임라인을 드래그**하면 실시간 타임스탬프 미리보기를 보며 탐색할 수 있습니다(손을 떼면 이동합니다).
- 하드 자막 흐림 효과가 켜져 있을 때 터치로 **흐림 마스크를 드래그하거나 크기를 조정**할 수 있습니다.

### 모바일 오버레이 {#mobile-overlay}

재생이 일시 정지되었거나 녹화 중일 때 동영상 상단에 모바일 오버레이 알약이 표시됩니다.

- 가운데 표시를 **위나 아래로 스와이프**해 세 가지 모드를 전환하세요.
    1. **현재 타임스탬프** (`0:00`)
    2. **자막 오프셋** (`±0.00`)
    3. **재생 속도** (`×1.00`)
- 오프셋이나 재생 속도 표시를 **탭**하면 정확한 값을 입력할 수 있습니다.
- 표시 옆의 **`<` 또는 `>`를 탭**하면 다음과 같이 작동합니다.
    - **타임스탬프** 모드에서는 이전 또는 다음 자막으로 이동합니다(자막이 없으면 설정한 [탐색 간격](../reference/settings.md#seek-interval-seconds)만큼 이동).
    - **자막 오프셋** 모드에서는 이전 또는 다음 자막이 현재 타임스탬프에 맞도록 오프셋을 조정합니다.
    - **재생 속도** 모드에서는 설정한 [재생 속도 조정 단계](../reference/settings.md#playback-speed-adjust-step)에 따라 속도를 낮추거나 높입니다.
- **`<` 또는 `>`를 길게 누르면** 오프셋 모드에서는 자막 오프셋이 ±100ms씩 반복 조정되고, 재생 속도 모드에서는 설정한 [재생 속도 조정 단계](../reference/settings.md#playback-speed-adjust-step)에 따라 속도가 반복 조정됩니다.
- 알약의 **동작 버튼**:
    - **자막 추출 / 녹화**: 탭하면 현재 자막을 추출합니다(자막이 없거나 녹화 중이면 수동 녹화를 시작하거나 중지합니다). **길게 누르면** 캡처 메뉴가 열립니다. 자막이 로드된 상태에서도 **녹화 시작**을 선택할 수 있고, 현재 자막을 **복사**하거나 **스크린샷**으로 마지막에 추출한 카드의 이미지를 현재 프레임으로 바꿀 수 있습니다.
    - **자막**: 탭하면 모든 자막이 켜지거나 꺼집니다. 여러 자막 트랙이 로드되었다면 **길게 눌러** 개별 동영상 자막 트랙을 전환할 수 있습니다.
    - **재생 모드 및 레시피**: 탭하면 재생 모드와 레시피를 전환합니다.
    - **단어 상태**([**자막에서 단어 수집 사용 설정**](../reference/settings.md#enable-word-collection-from-subtitles)을 활성화한 트랙에서 단어를 탭한 뒤 표시): 태그 아이콘을 탭해 단어 상태를 설정하거나 **무시됨**을 전환합니다.

### 자막 목록 {#subtitle-list}

세로 화면에서는 자막 목록이 동영상 아래에 표시되고, 가로 화면에서는 동영상 옆에 표시됩니다. 두 방향 모두 동영상 컨트롤에서 목록을 표시하거나 숨길 수 있습니다.

- **자막을 탭**하면 해당 위치로 이동합니다. 단어를 탭하면 마우스 오버 주석이 표시됩니다. [**자막에서 단어 수집 사용 설정**](../reference/settings.md#enable-word-collection-from-subtitles)을 활성화하면 모서리에 태그 버튼도 나타나 상태를 설정하거나 **무시됨**을 전환할 수 있습니다. 한 손가락으로 길게 누르면 기본 텍스트 선택 기능을 사용할 수 있습니다(복사 또는 검색).
- 자막 행을 **두 손가락으로 길게 누르면** 다중 선택 모드가 시작됩니다. 그런 다음 **다른 행을 탭**해 선택하거나 선택을 해제하고, 한 손가락으로 평소처럼 스크롤할 수 있습니다. 상단 바의 **자막 추출**을 탭하면 선택한 범위를 함께 추출하고, **취소**를 탭하거나 마지막 행의 선택을 해제하면 종료됩니다.
- 자막 목록의 아무 곳이나 **세 손가락으로 드래그**하거나 가장자리를 드래그해 크기를 조정할 수 있습니다(세로 화면에서는 위아래로, 가로 화면에서는 좌우로). 세로 화면에서는 동영상의 화면 비율에 맞는 높이에 맞춰지지만 양방향으로 더 조정할 수 있습니다. 가로 화면에서는 동영상이 화면에 맞춰지면 더 이상 줄어들지 않습니다.
- 자막 목록을 **세 손가락으로 길게 누르면** 검색창 **찾기**가 열립니다(`Ctrl+F` / `Cmd+F`의 터치 방식입니다).

## PC의 AnkiConnect 및 Yomitan에 연결하기 {#connecting-to-pc}

Android에서는 [AnkiConnect Android](#anki-integration)를 기기에서 직접 실행할 수 있습니다. 작동하지 않거나 데스크톱 Anki로 자막을 추출하려는 경우, iOS를 사용하거나 [yomitan-api](https://github.com/yomidevs/yomitan-api)를 통한 [주석](./annotation.md) 기능이 필요한 경우에는 모바일 asbplayer를 PC에서 실행 중인 AnkiConnect 및 `yomitan-api`에 연결할 수 있습니다.

가장 간단하고 안정적인 방법은 [Tailscale](https://tailscale.com/)을 사용하는 것입니다. 개인 용도는 무료이며, 집과 외부에서 모두 안정적으로 작동하고 HTTPS를 자동으로 제공하므로 로컬 포트를 직접 공개하는 것보다 훨씬 안전합니다.

1. PC와 모바일 기기 모두에 [Tailscale](https://tailscale.com/)을 설치하고 로그인한 다음 Tailscale 관리 콘솔에서 HTTPS 인증서를 활성화하세요.
2. PC에서 AnkiConnect(`8765`)와 선택적으로 `yomitan-api`(`19633`)를 tailnet에서 HTTPS로 공개하세요.

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (주석용)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. Tailscale이 연결된 모바일 기기에서 asbplayer 설정을 열고 [**AnkiConnect URL**](../reference/settings.md#ankiconnect-url)과 [**Yomitan API URL**](../reference/settings.md#yomitan-api-url)을 `tailscale serve`에 표시된 `https://<machine>.<tailnet>.ts.net:8765` 및 `:19633` URL로 설정하세요.
4. PC에서 Tailscale을 무인 모드로 실행하도록 설정해 시작할 때 자동으로 계속 작동하게 하세요. AnkiConnect를 사용하려면 **Anki**가 계속 열려 있어야 하며, `yomitan-api`를 사용하려면 **데스크톱 브라우저**가 실행 중이어야 합니다.

:::note
Tailscale 같은 도구 없이 직접 연결하는 경우(예: 로컬 LAN IP 사용) 추가 설정이 필요하고, 포트 전달 없이는 외부에서 사용할 수 없으며, asbplayer 웹사이트가 HTTPS로 제공되므로 브라우저의 혼합 콘텐츠 규칙에 의해 차단될 수 있습니다.
:::

## Android {#android}

브라우저 확장 프로그램과 AnkiConnect Android는 Android 기기 전용입니다.

### 확장 프로그램 {#extension}

:::warning
**사용할 수 없는 기능이 많습니다**: **사이드 패널**, **스크린샷**, **WebSocket 인터페이스**. 브라우저별 지원 및 미지원 기능은 [호환성](../compatibility.md#browsers-and-features) 섹션의 표를 참조하세요.
:::

웹사이트와 마찬가지로 asbplayer 확장 프로그램의 주요 인터페이스는 **오버레이 UI**입니다. 사이드 패널을 사용할 수 없으므로 **브라우저 확장 프로그램 메뉴에서 asbplayer 버튼을 선택해 자막을 불러옵니다**. (Bluetooth) 키보드는 필수는 아니지만 확장 프로그램에서 [키보드 단축키](../reference/settings.md#keyboard-shortcuts)를 사용하려는 경우 매우 유용합니다.

asbplayer를 설치할 수 있는 Android 브라우저는 다음과 같습니다.

#### Firefox for Android {#firefox-for-android}

<a href={project.extension.firefoxAndroid.storeUrl}>AMO 페이지</a>에서 asbplayer를 설치하세요. Firefox for Android는 Firefox와 같은 제한이 있어 DRM으로 보호된 스트림의 오디오를 녹음할 수 없습니다.

#### Edge Canary {#edge-canary}

Edge Canary는 확장 프로그램을 실행할 수 있는 또 다른 Chromium 기반 모바일 브라우저입니다. 이 문서를 작성하는 시점에 Edge Canary의 asbplayer는 오디오 녹음을 지원하지 않습니다.
Edge Canary에 asbplayer를 설치하려면 다음 단계를 따르세요.

1. <a href={`${project.urls.repo}/releases/latest`}>릴리스 페이지</a>에서 asbplayer `crx` 파일을 다운로드하세요.
2. 아직 활성화하지 않았다면 Edge Canary 설정에서 "Microsoft Edge 정보"를 열고 빌드 버전 문자열을 여러 번 눌러 개발자 모드를 활성화하세요.
3. **개발자 옵션**에서 **crx 확장 프로그램 설치**를 누르고 방금 다운로드한 `crx` 파일을 선택하세요.

#### Kiwi Browser (개발 중단) {#kiwi-browser-discontinued}

Kiwi Browser는 확장 프로그램을 실행할 수 있는 Chromium 기반 모바일 브라우저입니다. 하지만 개발이 중단되어 [GitHub 페이지](https://github.com/kiwibrowser/src.next/releases)에서만 설치할 수 있습니다. Kiwi Browser를 설치한 뒤 Chrome <a href={project.extension.chrome.storeUrl}>웹 스토어</a>에서 asbplayer를 설치할 수 있습니다.

### Anki 통합 {#anki-integration}

기기에서 Anki를 로컬로 통합하려면 [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid)를 설치하세요. 데스크톱 Anki에 연결하려면 [PC의 AnkiConnect 및 Yomitan에 연결하기](#connecting-to-pc)를 참조하세요.
