---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# 자막 타이밍 {#subtitle-timing}

자막 파일의 타이밍이 불러온 동영상과 맞지 않는 경우가 많습니다. 이 문제를 해결할 수 있도록 asbplayer에서는 자막 타이밍을 직접 조정하는 기능을 제공합니다.

## 키보드 단축키 {#keyboard-shortcuts}

자막 타이밍을 가장 빠르게 맞추려면 [자막 오프셋 키보드 단축키](../reference/settings.md#subtitle-offset-keyboard-shortcuts)를 사용하세요. 자막 오프셋을 조정하는 단축키는 두 가지입니다.

- `Ctrl + Left/Right` 또는 `Shift + Left/Right`: 현재 타임스탬프를 왼쪽 또는 오른쪽 자막에 맞춥니다.
- `Ctrl + Shift + Left/Right`: 현재 타임스탬프를 왼쪽 또는 오른쪽으로 `100ms` 이동합니다.

대개 다음 순서로 올바른 오프셋을 찾을 수 있습니다.

1. 등장인물이 말하기 시작할 때까지 기다립니다.
2. 해당 대사와 일치하는 자막이 화면에 나타날 때까지 `Ctrl + Left/Right`를 누릅니다.
3. 자막 타이밍이 대사와 정확히 맞을 때까지 `Ctrl + Shift + Right/Left`를 누릅니다.

## 오버레이 UI {#overlay-ui}

오버레이 UI에는 위 키보드 단축키와 같은 기능을 수행하는 버튼이 있습니다.

1. 가장 오른쪽 영역을 스크롤해 **가운데** 컨트롤로 이동합니다.
2. 왼쪽 또는 오른쪽 버튼을 클릭해 해당 방향의 자막을 현재 타임스탬프에 맞춥니다.
3. 왼쪽 또는 오른쪽 버튼을 **길게 누르면** 현재 타임스탬프를 해당 방향으로 `100ms` 이동합니다.

<Video src="/video/generated/overlay-ui.mp4" width={392} />
