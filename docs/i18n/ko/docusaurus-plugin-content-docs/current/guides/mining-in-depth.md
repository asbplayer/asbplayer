---
sidebar_position: 3
---

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import AnkiDialogMap from '@site/src/components/AnkiDialogMap';
import ImageIcon from '@site/src/components/ImageIcon';

# 마이닝 자세히 알아보기 {#mining-in-depth}

asbplayer를 사용하면 필요와 선호에 따라 여러 방법으로 문장 마이닝을 할 수 있습니다.

## Anki 내보내기 대화상자 열기 {#opening-the-anki-export-dialog}

**Anki 내보내기 대화상자**를 여는 방법은 여러 가지입니다.

1. **사이드 패널**의 **자막 목록** 또는 웹사이트에 있는 **자막 마이닝** <NoteAddIcon /> 버튼을 클릭합니다.

    <Screenshot
        src="/img/generated/panel-subtitle-list.png"
        alt="A subtitle row in the side panel's list with its Mine Subtitle button hovered"
        width={400}
        style={{ marginTop: 8 }}
    />

2. 스트리밍 동영상 또는 모바일 웹사이트의 **오버레이 UI**에서 **자막 마이닝** <NoteAddIcon /> 버튼을 클릭합니다.

    <Screenshot
        src="/img/generated/overlay-mine-button.png"
        alt="The video overlay with the Mine Subtitle button hovered"
        width={434}
        style={{ marginTop: 8 }}
    />

3. 기본값이 `Ctrl + Shift + X`인 **현재 자막을 마이닝하고 Anki 대화상자 열기** [마이닝 키보드 단축키](../reference/settings.md#mining-keyboard-shortcuts)를 사용합니다.
4. 스트리밍 동영상에서 마우스 오른쪽 버튼을 클릭하고 asbplayer → **자막 마이닝**을 선택합니다.

    <Screenshot
        src="/img/asbplayer-right-click-mine.png"
        alt="The asbplayer extension's right-click menu with the 'mine subtitle' command selected."
        width={434}
        style={{ marginTop: 8 }}
    />


:::info
1번과 2번 방법은 [마이닝 버튼 기본 동작](../reference/settings#mining-button-default-action)이 "Anki 대화상자 표시"로 설정된 경우에만 대화상자를 엽니다.
:::

:::info
_빈_ 자막 트랙이 불러와져 있고 오디오 녹음이 사용 설정된 경우 위 동작을 처음 실행하면 오디오 녹음을 시작하고, 두 번째 실행하면 Anki 대화상자를 엽니다.
:::

## 카드 조정하기 {#adjusting-cards}

내보내기 전에 대화상자에서 카드를 조정할 수 있습니다.

대화상자의 항목을 선택하면 해당 설명으로 이동합니다.

<AnkiDialogMap />

### 선택한 시간 범위 {#selected-time-range}

대화상자 아래쪽의 **슬라이더**를 사용해 선택한 시간 범위를 변경할 수 있습니다.

- 직접 수정하지 않았다면 **문장 필드**가 선택한 시간 범위에 맞춰 자동으로 업데이트됩니다.
- 로컬 파일에서는 오디오 클립도 자동으로 업데이트됩니다.
- 스트리밍 동영상에서는 선택한 시간 범위로 오디오 클립을 다시 녹음할 수 있습니다.

### 오디오 필드 {#audio-field}

**오디오 필드**에는 녹음한 오디오 클립이 표시되며 세 가지 버튼을 사용할 수 있습니다.

- **재생/일시 정지** — 대화상자에서 오디오 클립을 미리 듣습니다.
- **다시 녹음** — 현재 선택한 시간 범위로 오디오를 다시 녹음합니다(스트리밍 동영상만 해당하며 다시 녹음 콜백을 사용할 수 있을 때 표시됨).
- **다운로드** — 오디오 클립을 파일로 기기에 다운로드합니다.

### 텍스트 필드 {#text-fields}

문장, 정의, 단어, 사용자 지정 필드, 출처, URL, 태그 등 모든 텍스트 필드를 수정할 수 있습니다. 보통 별도의 사전 앱을 사용해 정의 필드를 채웁니다.

### 이미지 필드 {#image-field}

로컬 파일에서는 **이미지 필드**의 **미리보기 버튼** <ImageIcon />을 클릭해 스크린샷을 추출할 동영상 타임스탬프를 변경할 수 있습니다.

## 카드 내보내기 {#exporting-cards}

대화상자 아래쪽의 버튼을 사용해 카드를 내보냅니다. 내보내기 방식은 세 가지입니다.

1. **내보내기**: 대화상자의 내용으로 카드를 내보냅니다.
2. **마지막 카드 업데이트**: 대화상자의 내용으로 Anki 덱의 마지막 카드를 업데이트합니다.
3. **Anki에서 열기**: 대화상자의 내용이 미리 입력된 Anki 카드 만들기를 엽니다.

## 대화상자 없이 마이닝하기 {#dialog-less-mining-flows}

Anki와 연동되는 사전 앱을 asbplayer와 함께 사용하면 단어 정의를 포함하면서 Anki 대화상자를 건너뛰고 마이닝할 수 있습니다. 현재 이러한 기능을 제공하는 가장 널리 쓰이는 사전 앱은 [Yomitan](https://yomitan.wiki/)입니다.

### 마지막 카드 업데이트 {#update-last-card}

A. Yomitan을 사용한 마이닝 과정은 다음과 같습니다.

1. Yomitan을 사용해 마이닝하려는 자막 속 단어를 강조 표시합니다.
2. Yomitan의 카드 만들기 버튼으로 카드를 만듭니다.
3. 바로 asbplayer의 **마지막 카드 업데이트** [마이닝 키보드 단축키](../reference/settings.md#mining-keyboard-shortcuts)(`Ctrl + Shift + U`)를 사용해 asbplayer가 제공하는 내용으로 카드를 업데이트합니다.

이 방법에서는 대화상자를 건너뛰므로 카드를 수정할 기회도 사라집니다. 다음 방법으로 해결할 수 있습니다.

- 마지막 단계에서 카드를 바로 업데이트하는 대신 `Ctrl + Shift + X`를 사용해 대화상자를 열고 카드를 조정한 다음 대화상자에서 **마지막 카드 업데이트**를 선택할 수 있습니다. 대화상자를 거치면서도 Yomitan이 자동으로 제공한 단어 정의를 활용할 수 있습니다.
- 카드를 만든 _후에도_ 기본값이 `Ctrl + Shift + V`인 **스크린샷 직접 촬영** [마이닝 키보드 단축키](../reference/settings.md#mining-keyboard-shortcuts)로 **Anki 내보내기 대화상자**를 열 수 있습니다.

### 원클릭 {#one-click}

자세한 내용은 [원클릭 마이닝](./one-click-mining.md) 안내를 참고하세요.
