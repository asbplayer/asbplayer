import { expect, type Locator } from '@playwright/test';
import path from 'node:path';
import { test, videoDataSyncFrame } from '../fixtures/extension';
import { injectCursor } from '../fixtures/cursor';
import { cropVideo } from '../fixtures/video';
import { DEMO_VIDEO_DIR, DOCS_VIDEO_DIR } from '../fixtures/paths';

const VIDEO_ID = 'NiTsduRreug';
const VIDEO_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}&hl=en`;
const CUE = 'how do we acquire language?';
const WORD = 'acquire';
const VIEWPORT = { width: 1280, height: 720 };

const RECORDING = path.join(DEMO_VIDEO_DIR, 'youtube-subtitle-selection.webm');
const OUTPUT = path.resolve(DOCS_VIDEO_DIR, '..', 'asbplayer-1.mp4');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Demonstrates loading YouTube's auto-detected captions and selecting a word. Runs against
// the live site, so it is demo-only and never part of `pnpm verify`.
test('records the homepage subtitle-selection demo', async ({ ext }) => {
    test.setTimeout(300_000);

    // YouTube picks its UI language from the cookie, not from the browser's locale.
    await ext.context.addCookies([{ name: 'PREF', value: 'hl=en', domain: '.youtube.com', path: '/' }]);

    const startedAt = Date.now();
    const video = await ext.context.newPage();
    const session = await ext.context.newCDPSession(video);
    await video.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
    await video.goto(VIDEO_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const playerVideo = video.locator('#movie_player video');
    await playerVideo.waitFor({ state: 'visible', timeout: 60_000 });

    // CDP mouse input bypasses Playwright's slowMo, so the cursor can actually glide between
    // targets instead of jumping and then sitting still. Each segment eases into its target.
    const pointer = { x: 640, y: 360 };
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const movePointer = async (x: number, y: number, buttons = 0) => {
        await session.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x,
            y,
            button: buttons === 0 ? 'none' : 'left',
            buttons,
        });
        pointer.x = x;
        pointer.y = y;
    };
    const glide = async (x: number, y: number, duration = 500, buttons = 0) => {
        const fromX = pointer.x;
        const fromY = pointer.y;
        const start = Date.now();
        for (;;) {
            const t = Math.min(1, (Date.now() - start) / duration);
            const eased = ease(t);
            await movePointer(fromX + (x - fromX) * eased, fromY + (y - fromY) * eased, buttons);
            if (t >= 1) break;
            await sleep(16);
        }
    };
    const clickPointer = async (x: number, y: number) => {
        await glide(x, y, 450);
        await session.send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x,
            y,
            button: 'left',
            buttons: 1,
            clickCount: 1,
        });
        await sleep(60);
        await session.send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x,
            y,
            button: 'left',
            buttons: 0,
            clickCount: 1,
        });
    };
    const clickLocator = async (locator: Locator) => {
        const box = await locator.boundingBox();
        if (box === null) throw new Error('Cursor target has no bounding box');
        await clickPointer(box.x + box.width / 2, box.y + box.height / 2);
    };
    const dragPointer = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
        await glide(from.x, from.y, 450);
        await session.send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: from.x,
            y: from.y,
            button: 'left',
            buttons: 1,
            clickCount: 1,
        });
        await sleep(60);
        await glide(to.x, to.y, 500, 1);
        await session.send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: to.x,
            y: to.y,
            button: 'left',
            buttons: 0,
            clickCount: 1,
        });
    };

    // Park the pointer so the cursor has a sensible starting point.
    await movePointer(640, 360);

    // Playback initializes the caption tracks that the picker lists.
    await playerVideo.evaluate((element) => {
        element.muted = true;
        return element.play();
    });
    await video.waitForFunction(
        () => {
            const player = document.querySelector('#movie_player') as any;
            return (player?.getAudioTrack?.()?.captionTracks?.length ?? 0) > 0;
        },
        undefined,
        { timeout: 30_000 }
    );

    // The site's WEB timedtext URLs return empty bodies to automated sessions. Fetch the
    // same English track through YouTube's Android client and serve it to the extension.
    const englishXml = await video.evaluate(async (videoId) => {
        const apiKey = (window as any).ytcfg?.get?.('INNERTUBE_API_KEY');
        const response = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'en' } },
                videoId,
            }),
        });
        const payload = await response.json();
        const track = payload.captions.playerCaptionsTracklistRenderer.captionTracks.find(
            (candidate: any) => candidate.languageCode === 'en'
        );
        return (await fetch(`${track.baseUrl}&fmt=srv3`)).text();
    }, VIDEO_ID);
    await video.route('**/api/timedtext**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/xml', body: englishXml })
    );

    const cueStartMs = (() => {
        const paragraphs = englishXml.match(/<p [^>]*>[\s\S]*?<\/p>/g) ?? [];
        const cue = paragraphs.find((paragraph) => paragraph.replace(/<[^>]+>/g, '').includes(CUE));
        return Number(cue?.match(/\bt="(\d+)"/)?.[1] ?? 0);
    })();
    expect(cueStartMs).toBeGreaterThan(0);

    // Theater mode keeps the picker fully over the player instead of the sidebar.
    await video.evaluate(() => (document.querySelector('.ytp-size-button') as HTMLElement | null)?.click());
    await sleep(1000);

    // The side panel cannot be recorded, so open the picker the way its Load Subtitles button
    // does.
    const worker = ext.context.serviceWorkers()[0];
    if (worker === undefined) throw new Error('Extension service worker is not running');
    const picker = videoDataSyncFrame(video);
    const pickerAt = Date.now();
    await worker.evaluate(async () => {
        const api = (globalThis as any).chrome;
        const tabs = await api.tabs.query({ url: 'https://www.youtube.com/*' });
        const tabId = tabs[0]?.id;
        if (tabId === undefined) throw new Error('YouTube tab is not open');
        await api.tabs.sendMessage(tabId, {
            sender: 'asbplayer-extension-to-video',
            message: { command: 'toggle-video-select' },
        });
    });
    await picker
        .getByRole('combobox', { name: 'Subtitle Track 1' })
        .waitFor({ state: 'visible', timeout: 20_000 });

    // The picker is a srcdoc iframe, so it misses the context cursor. Give it one and hide the
    // top-page cursor while the dialog is open.
    const frames = video.frames();
    let pickerFrame: (typeof frames)[number] | undefined;
    for (const frame of frames) {
        if (frame === video.mainFrame()) continue;
        const isPicker = await frame
            .evaluate(() => document.body?.innerText?.includes('Select Subtitles') ?? false)
            .catch(() => false);
        if (isPicker) pickerFrame = frame;
    }
    if (pickerFrame === undefined) throw new Error('Subtitle picker frame not found');
    await pickerFrame.evaluate(injectCursor);
    const setTopCursorVisible = (visible: boolean) =>
        video.evaluate((visible) => {
            const cursor = document.getElementById('asb-e2e-cursor') as HTMLDivElement | null;
            if (cursor === null) return;
            cursor.style.display = visible ? 'block' : 'none';
            if (visible) (cursor as HTMLDivElement & { showPopover?: () => void }).showPopover?.();
        }, visible);
    await setTopCursorVisible(false);

    await clickLocator(picker.getByRole('combobox', { name: 'Subtitle Track 1' }));
    const english = picker.getByRole('option', { name: 'English', exact: true }).first();
    await english.waitFor({ state: 'visible', timeout: 10_000 });
    await clickLocator(english);
    // Seek right away; before the first cue the overlay shows the track's filename.
    await clickLocator(picker.getByRole('button', { name: 'OK', exact: true }));
    await expect(picker.getByRole('combobox', { name: 'Subtitle Track 1' })).toBeHidden({ timeout: 30_000 });
    await setTopCursorVisible(true);

    // Seek into the cue with the player's own progress bar, then pause so it stays on screen.
    const duration = await playerVideo.evaluate((element) => element.duration);
    const slider = video.getByLabel('Seek slider');
    const sliderBox = await slider.boundingBox();
    if (sliderBox === null) throw new Error('Seek slider has no bounding box');
    const seekX = sliderBox.x + ((cueStartMs / 1000 + 0.4) / duration) * sliderBox.width;
    const seekY = sliderBox.y + sliderBox.height / 2;

    await clickPointer(seekX, seekY);
    await ext.pauseVideo(video);

    const cueVisible = () =>
        video.evaluate((text) => {
            return Array.from(document.querySelectorAll('div.asbplayer-subtitles')).some((element) => {
                const rect = element.getBoundingClientRect();
                return rect.width > 0 && rect.x < window.innerWidth && element.textContent?.includes(text);
            });
        }, CUE);
    await expect.poll(cueVisible, { timeout: 10_000 }).toBe(true);

    const wordRect = await video.evaluate(
        ({ cue, word }) => {
            for (const container of Array.from(document.querySelectorAll('div.asbplayer-subtitles'))) {
                const rect = container.getBoundingClientRect();
                if (rect.width === 0 || rect.x > window.innerWidth) continue;
                const node = container.querySelector('span')?.firstChild;
                const text = node?.textContent ?? '';
                if (!text.includes(cue)) continue;
                const start = text.indexOf(word);
                const range = document.createRange();
                range.setStart(node!, start);
                range.setEnd(node!, start + word.length);
                const box = range.getBoundingClientRect();
                return { x: box.x, y: box.y, width: box.width, height: box.height };
            }
            return undefined;
        },
        { cue: CUE, word: WORD }
    );
    if (wordRect === undefined) throw new Error('Word not found in the visible subtitle');

    await dragPointer(
        { x: wordRect.x + 2, y: wordRect.y + wordRect.height / 2 },
        { x: wordRect.x + wordRect.width - 2, y: wordRect.y + wordRect.height / 2 }
    );
    await expect.poll(() => video.evaluate(() => window.getSelection()?.toString())).toBe(WORD);
    await expect.poll(() => video.evaluate(() => document.getElementById('asb-e2e-cursor') !== null)).toBe(true);
    await video.waitForTimeout(1200);

    const finishedAt = Date.now();

    const recordingPage = video.video();
    await video.close();
    if (recordingPage === null) throw new Error('Demo recording was not started');
    await recordingPage.saveAs(RECORDING);

    // The context starts recording before this body, so +1s lands the clip just before the
    // picker.
    const start = Math.max(0, (pickerAt - startedAt) / 1000 + 1);
    const durationSeconds = (finishedAt - startedAt) / 1000 - start + 0.5;

    await cropVideo({
        input: RECORDING,
        output: OUTPUT,
        x: 0,
        y: 0,
        width: VIEWPORT.width,
        height: VIEWPORT.height,
        start,
        duration: durationSeconds,
    });
});
