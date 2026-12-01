---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# 字幕のタイミング調整 {#subtitle-timing}

字幕ファイルは、読み込んだ動画ソースとタイミングが合わないことがよくあります。asbplayerでは字幕のタイミングを手動で調整できます。

## キーボードショートカット {#keyboard-shortcuts}

字幕のタイミングをすばやく修正するには、[字幕表示タイミングのキーボードショートカット](../reference/settings.md#subtitle-offset-keyboard-shortcuts)を使います。字幕表示タイミングの調整には、次の2種類のショートカットがあります。

- `Ctrl + Left/Right`または`Shift + Left/Right`: 現在のタイムスタンプを前後の字幕に合わせます。
- `Ctrl + Shift + Left/Right`: 現在のタイムスタンプを左右に`100ms`移動します。

通常は、次の手順で適切なオフセットを見つけます。

1. 登場人物が話し始めるのを待ちます。
2. 話している内容に合う字幕が表示されるまで`Ctrl + Left/Right`を押します。
3. 字幕のタイミングが会話に正確に合うまで`Ctrl + Shift + Right/Left`を押します。

## オーバーレイUI {#overlay-ui}

オーバーレイUIには、上記のキーボードショートカットと同じ操作を行うボタンがあります。

1. 右端のセクションをスクロールし、**中央**のコントロールを表示します。
2. 左または右のボタンをクリックして、前後の字幕を現在のタイムスタンプに合わせます。
3. 左または右のボタンをクリックして**長押し**すると、現在のタイムスタンプを`100ms`移動できます。

<Video src="/video/generated/overlay-ui.mp4" width={392} />
