---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android 與 iOS {#mobile}

雖然使用體驗比桌面版有限，但可以在 Android 與 iOS 裝置上使用 asbplayer。

## 網站 {#website}

<a href={project.urls.app}>網站</a>可以在 Android 與 iOS 上使用。在行動裝置上，暫停時**懸浮介面**會顯示在影片頂端，並搭配用於播放與跳轉的觸控手勢。

作為漸進式網頁應用程式，網站也可以安裝至主畫面供離線使用。PWA 設定請參閱[安裝為應用程式（離線）](./install-as-app.md#add-to-home-screen)。

:::note
iOS Safari 不支援持續性的本機檔案控制代碼（File System Access API），因此**還原上次工作階段**無法在關閉應用程式後自動重新開啟本機影片檔案。開始新工作階段時，請從「檔案」應用程式再次選取影片檔案。
:::

### 媒體控制項與背景播放 {#media-controls}

影片會顯示在裝置的媒體控制項中，例如鎖定畫面、iOS 的控制中心或 Android 的媒體通知，並顯示標題與影片畫面。你可以在那裡播放、暫停、拖曳進度，並依設定的[跳轉間隔](../reference/settings.md#seek-interval-seconds)向前或向後跳轉。切換至其他應用程式或鎖定螢幕時，播放會繼續。

:::note
在 iOS 上，影片暫停超過幾秒後，無論是在應用程式內或在媒體控制項中暫停，都無法從背景的媒體控制項繼續播放。媒體控制項會顯示正在播放，但沒有聲音，影片也不會前進。請開啟應用程式，然後暫停再播放以繼續。這是 [WebKit 錯誤](https://bugs.webkit.org/show_bug.cgi?id=243258)。
:::

### 子母畫面 {#picture-in-picture}

當瀏覽器支援時，底部控制項會顯示**子母畫面**按鈕，將影片移至浮動視窗，讓你在使用其他應用程式時仍能繼續觀看。

### 影片手勢 {#video-gestures}

- **在影片（或黑邊區域）上單指輕點**可切換播放與暫停。
- **在左側或右側雙指輕點**（螢幕外側 35%）會依設定的[跳轉間隔](../reference/settings.md#seek-interval-seconds)向後或向前跳轉，且不會暫停播放。快速連續輕點同一側會持續累加。
- **向左或向右滑動**會跳至上一句（向左滑）或下一句（向右滑）字幕的開頭。
- **輕點字幕或詞彙**可顯示懸停標註（例如僅在懸停時顯示的讀音、釋義彈出視窗、突顯或模糊字幕）。輕點另一個詞彙可切換，再次輕點或輕點字幕外側可關閉。
- **拖曳底部控制項的時間軸**可一邊拖曳一邊預覽時間戳記（放開時跳轉）。
- 啟用硬字幕模糊時，可用觸控**拖曳或調整模糊遮罩大小**。

### 行動版懸浮介面 {#mobile-overlay}

只要播放處於暫停狀態（或正在錄音），行動版懸浮膠囊就會出現在影片頂端。

- **在中央讀數上向上或向下滑動**可切換三種模式：
    1. **目前時間**（`0:00`）
    2. **字幕偏移**（`±0.00`）
    3. **播放速度**（`×1.00`）
- **輕點偏移或播放速度讀數**可直接輸入精確數值。
- **輕點讀數旁的 `<` 或 `>`**：
    - 在**時間**模式下，跳至上一句或下一句字幕（未載入字幕時則依設定的[跳轉間隔](../reference/settings.md#seek-interval-seconds)跳轉）。
    - 在**字幕偏移**模式下，移動字幕偏移，將上一句或下一句字幕對齊至目前時間。
    - 在**播放速度**模式下，依設定的[播放速度調整步長](../reference/settings.md#playback-speed-adjust-step)降低或提高播放速度。
- **按住 `<` 或 `>`** 可依設定的[播放速度調整步長](../reference/settings.md#playback-speed-adjust-step)，連續以 ±100 毫秒調整字幕偏移（偏移模式）或連續調整播放速度（播放速度模式）。
- 膠囊上的**動作按鈕**：
    - **挖掘／錄音**：輕點以挖掘目前字幕（未載入字幕或正在錄音時則開始／停止手動錄音）。**長按**開啟擷取選單（即使已載入字幕也**開始錄音**、**複製**目前字幕，以及**截圖**以目前畫格取代上一張挖掘卡片的截圖）。
    - **字幕**：輕點以開啟或關閉所有字幕。載入多個字幕軌道時，**長按**可個別切換影片字幕軌道。
    - **播放模式與方案**：輕點以切換播放模式與方案。
    - **詞彙狀態**（在啟用[**允許直接從字幕收集詞彙**](../reference/settings.md#enable-word-collection-from-subtitles)的軌道上輕點詞彙後出現）：輕點標籤圖示以標記詞彙狀態或切換**已忽略**。

### 字幕清單 {#subtitle-list}

直向時，字幕清單會堆疊在影片下方；橫向時，則會出現在影片旁邊。無論方向為何，都可以從影片控制項切換顯示。

- **輕點字幕**可跳至該字幕。輕點詞彙會顯示其懸停標註。啟用[**允許直接從字幕收集詞彙**](../reference/settings.md#enable-word-collection-from-subtitles)時，角落也會顯示標籤按鈕，用於標記狀態或切換**已忽略**。單指長按仍會使用原生文字選取（用於複製或查詢）。
- **在字幕列上雙指按住**進入多選模式，然後**輕點其他列**以選取或取消選取，同時仍可用單指正常捲動。輕點頂端列的**挖掘**可一起挖掘選取的範圍，或輕點**取消**（或取消選取最後一列）結束選取。
- **在字幕清單任何位置三指拖曳**（或拖曳其邊緣）可調整大小（直向為向上或向下，橫向為向左或向右）。直向拖曳時會吸附至貼齊畫面比例的高度，但仍可往任一方向調整超過該高度；橫向縮小時，會停在影片貼齊顯示區域為止。
- **在字幕清單上三指按住**可開啟**尋找**搜尋列（相當於觸控版的 `Ctrl+F` / `Cmd+F`）。

## 在電腦上連線至 AnkiConnect 與 Yomitan {#connecting-to-pc}

在 Android 上，你可以直接在裝置上執行 [AnkiConnect Android](#anki-integration)。如果這對你不適用、你偏好挖掘到桌機版 Anki、你使用 iOS，或是你想要透過 [yomitan-api](https://github.com/yomidevs/yomitan-api) 使用[標註](./annotation.md)功能，都可以將行動版 asbplayer 連線至電腦上執行的 AnkiConnect 與 `yomitan-api`。

最簡單且最可靠的方式是使用 [Tailscale](https://tailscale.com/)。個人使用免費、在家或遠端都能穩定運作、自動提供 HTTPS，而且比直接暴露本機連接埠安全得多。

1. 在電腦與行動裝置上安裝並登入 [Tailscale](https://tailscale.com/)，並在 Tailscale 管理主控台啟用 HTTPS 憑證。
2. 在電腦上透過 HTTPS 在你的 tailnet 中暴露 AnkiConnect（`8765`），並選擇性暴露 `yomitan-api`（`19633`）：

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api（用於標註）
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. 在行動裝置上（已連線 Tailscale），開啟 asbplayer 的設定，將 [**AnkiConnect URL**](../reference/settings.md#ankiconnect-url) 與 [**Yomitan API URL**](../reference/settings.md#yomitan-api-url) 設為 `tailscale serve` 輸出的 `https://<machine>.<tailnet>.ts.net:8765` 與 `:19633` URL。
4. 將電腦上的 Tailscale 設定為無人值守模式，讓它在開機後自動持續提供服務。請注意，AnkiConnect 仍然需要**開啟 Anki**，而 `yomitan-api` 則需要**桌機版瀏覽器**正在執行。

:::note
不使用像 Tailscale 這類工具而直接連線（例如透過本機 LAN IP）需要額外設定、沒有連接埠轉送就無法在遠端使用，而且因為 asbplayer 網站託管於 HTTPS，可能會被瀏覽器的混合內容規則封鎖。
:::

## Android {#android}

瀏覽器擴充功能與 AnkiConnect Android 僅限 Android 裝置使用。

### 擴充功能 {#extension}

:::warning
**缺少許多功能**：**側邊欄**、**截圖**與 **WebSocket 介面**。各瀏覽器支援與不支援的功能表請參閱[相容性](../compatibility.md#browsers-and-features)章節。
:::

與網站相同，與 asbplayer 擴充功能互動的主要方式是**懸浮介面**。由於沒有側邊欄，因此**改為從瀏覽器的擴充功能選單中選取 asbplayer 按鈕來載入字幕**。雖然不一定要使用（藍牙）鍵盤，但對於偏好搭配擴充功能使用[鍵盤快捷鍵](../reference/settings.md#keyboard-shortcuts)的人來說，鍵盤可能非常實用。

以下是可安裝 asbplayer 的 Android 瀏覽器。

#### Android 版 Firefox {#firefox-for-android}

從 <a href={project.extension.firefoxAndroid.storeUrl}>AMO 頁面</a>安裝 asbplayer。Android 版 Firefox 與 Firefox 有相同的限制 - 無法錄製受 DRM 保護的串流音訊。

#### Edge Canary {#edge-canary}

Edge Canary 是另一款可執行擴充功能的 Chromium 行動瀏覽器。放眼目前，Edge Canary 上的 asbplayer 不支援音訊錄製。
在 Edge Canary 上安裝 asbplayer：

1. 從<a href={`${project.urls.repo}/releases/latest`}>發行頁面</a>下載 asbplayer 的 `crx` 檔案。
2. 如果尚未開啟開發人員模式，請前往 Edge Canary 設定的「關於 Microsoft Edge」，多次點擊版本號字串以啟用。
3. 從**開發人員選項**中點擊**透過 crx 安裝擴充功能**，然後選取你剛下載的 `crx` 檔案。

#### Kiwi Browser（已停止開發） {#kiwi-browser-discontinued}

Kiwi Browser 是可執行擴充功能的 Chromium 行動瀏覽器。不過，它的開發已經停止，唯一安裝方式是從 [GitHub 頁面](https://github.com/kiwibrowser/src.next/releases)下載。安裝 Kiwi Browser 後，即可從 Chrome <a href={project.extension.chrome.storeUrl}>線上應用程式商店</a>安裝 asbplayer。

### Anki 整合 {#anki-integration}

安裝 [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) 以在裝置上進行本機 Anki 整合，或者如果你偏好連線至桌機版 Anki，請參閱[在電腦上連線至 AnkiConnect 與 Yomitan](#connecting-to-pc)。
