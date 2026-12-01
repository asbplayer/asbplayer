---
sidebar_position: 3
---

import NoteAddIcon from '@site/src/components/NoteAddIcon';
import Screenshot from '@site/src/components/Screenshot';
import AnkiDialogMap from '@site/src/components/AnkiDialogMap';
import ImageIcon from '@site/src/components/ImageIcon';

# マイニングの詳細 {#mining-in-depth}

asbplayerでは、ニーズや好みに応じてさまざまな方法でセンテンスマイニングができます。

## Anki のエクスポートウィンドウを開く {#opening-the-anki-export-dialog}

**Anki のエクスポートウィンドウ**を開く方法はいくつかあります。

1. **サイドパネル**の**字幕リスト**またはウェブサイトにある**字幕をマイニングする** <NoteAddIcon /> ボタン。

    <Screenshot
        src="/img/generated/panel-subtitle-list.png"
        alt="A subtitle row in the side panel's list with its Mine Subtitle button hovered"
        width={400}
        style={{ marginTop: 8 }}
    />

2. ストリーミング動画またはモバイル版ウェブサイトの**オーバーレイUI**にある**字幕をマイニングする** <NoteAddIcon /> ボタン。

    <Screenshot
        src="/img/generated/overlay-mine-button.png"
        alt="The video overlay with the Mine Subtitle button hovered"
        width={434}
        style={{ marginTop: 8 }}
    />

3. **現在の字幕をマイニングしてAnki のエクスポートウィンドウを開く**[マイニングのキーボードショートカット](../reference/settings.md#mining-keyboard-shortcuts)（デフォルトは`Ctrl + Shift + X`）。
4. ストリーミング動画で右クリック → asbplayer → **字幕をマイニングする**。

    <Screenshot
        src="/img/asbplayer-right-click-mine.png"
        alt="The asbplayer extension's right-click menu with the 'mine subtitle' command selected."
        width={434}
        style={{ marginTop: 8 }}
    />


:::info
方法1と2では、ダイアログが開くのは、[マイニングボタンのデフォルト動作](../reference/settings#mining-button-default-action)が「Anki のエクスポートウィンドウを開く」に設定されている場合のみです。
:::

:::info
_空の_字幕トラックが読み込まれ、音声録音が有効な場合、上記の操作を初めて実行すると音声録音が始まり、2回目に実行するとAnki のエクスポートウィンドウが開きます。
:::

## カードの調整 {#adjusting-cards}

エクスポートする前に、ダイアログでカードを調整できます。

ダイアログの各部分を選択すると、その説明に移動できます。

<AnkiDialogMap />

### 選択した時間範囲 {#selected-time-range}

ダイアログ下部の**スライダー**で選択した時間範囲を変更できます。

- **文フィールド**が手動で編集されていない場合、選択した時間範囲に合わせて自動更新されます。
- ローカルファイルの場合、音声クリップも自動更新されます。
- ストリーミング動画の場合、選択した時間範囲で音声クリップを再録音できます。

### 音声フィールド {#audio-field}

**音声フィールド**には録音済みの音声クリップが表示され、3つの操作ボタンがあります。

- **再生／一時停止** — ダイアログ内で音声クリップをプレビューします。
- **再録音** — 現在選択されている時間範囲で音声を再録音します（ストリーミング動画のみ。再録音コールバックが使用可能な場合に表示されます）。
- **ダウンロード** — 音声クリップをファイルとして端末にダウンロードします。

### テキストフィールド {#text-fields}

文、定義、単語、カスタムフィールド、ソース、URL、タグなど、すべてのテキストフィールドを編集できます。通常、定義フィールドの入力には別の辞書アプリを使います。

### 画像フィールド {#image-field}

ローカルファイルの場合、**画像フィールド**の**プレビューボタン** <ImageIcon /> をクリックして、スクリーンショットを撮る動画のタイムスタンプを変更できます。

## カードのエクスポート {#exporting-cards}

ダイアログ下部のボタンでカードをエクスポートします。エクスポート方法は3種類あります。

1. **エクスポート**: ダイアログの内容でカードをエクスポートします。
2. **最後のカードを更新**: ダイアログの内容でAnkiデッキの最後のカードを更新します。
3. **Ankiで開く**: ダイアログの内容を入力済みの状態でAnkiのカード作成画面を開きます。

## ダイアログを使わないマイニングフロー {#dialog-less-mining-flows}

Ankiとも連携する辞書アプリとasbplayerを組み合わせると、単語の定義を追加し、Anki のエクスポートウィンドウを完全に省略したマイニングフローを実現できます。現在、これに使われる最も人気のある辞書アプリは[Yomitan](https://yomitan.wiki/)です。

### 最後のカードを更新 {#update-last-card}

Yomitanを使った、ダイアログを省略するマイニングフローは次のとおりです。

1. Yomitanを使い、字幕内でマイニングしたい単語を選択します。
2. Yomitanのカード作成ボタンを使ってカードを作成します。
3. すぐにasbplayerの**最後のカードを更新**[マイニングのキーボードショートカット](../reference/settings.md#mining-keyboard-shortcuts)（`Ctrl + Shift + U`）を使って、asbplayerが提供する情報でカードを更新します。

この方法の欠点は、ダイアログを省略するためカードを編集する機会もなくなることです。ただし、次の方法で回避できます。

- 最後の手順で直接カードを更新する代わりに、`Ctrl + Shift + X`を使ってダイアログを開き、カードを調整してからダイアログのGUIで**最後のカードを更新**できます。この方法ではダイアログを使いますが、Yomitanが自動で追加した単語の定義を活用できます。
- **スクリーンショットを手動で撮影**する[マイニングのキーボードショートカット](../reference/settings.md#mining-keyboard-shortcuts)（デフォルトは`Ctrl + Shift + V`）を使うと、カード作成後にいつでも**Anki のエクスポートウィンドウ**を開けます。

### ワンクリック {#one-click}

[ワンクリックマイニング](./one-click-mining.md)ガイドを参照してください。
