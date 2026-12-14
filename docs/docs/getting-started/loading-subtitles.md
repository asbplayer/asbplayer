---
sidebar_position: 1
---

import project from '@site/src/project';
import Screenshot from '@site/src/components/Screenshot';
import BrowserPopup from '@site/src/components/BrowserPopup';

# Loading subtitles {#loading-subtitles}

The first step to using asbplayer is to load subtitles onto a video source.

## Streaming video {#streaming-video}

1. Install the extension from Google's <a href={project.extension.chrome.storeUrl}>web store</a> for Chromium-based browsers, the Mozilla <a href={project.extension.firefox.storeUrl}>addon store</a> for Firefox, or from the <a href={`${project.urls.repo}/releases/latest`}>GitHub release</a>.

    :::warning
    asbplayer is missing some features on Firefox. See the [Compatibility](../compatibility.md#extension) section.  
    :::

2. Click 🧩 icon in browser toolbar → asbplayer → **Side Panel**

    <div>
        <BrowserPopup
            src="/img/generated/extension-popup.png"
            alt="The asbplayer popup opened from the browser toolbar, with the Side Panel button's tooltip"
        />
    </div>

3. Click **Load Subtitles** to load subtitles onto any video on the current page.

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

See the [Android guide](../guides/mobile.md#android).

## Video files {#video-files}

1. Open the <a href={project.urls.app}>website</a>.
2. Drag-and-drop video and subtitle files into the website.
