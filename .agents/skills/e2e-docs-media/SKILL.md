---
name: e2e docs media
description: Use when adding or changing documentation screenshots, images, or demo recordings produced by the Playwright harness in e2e/.
---

# e2e docs media

Produce committed documentation media with the Playwright harness in `e2e/`. Read
`e2e/README.md` for structure and conventions.

## Pick the output

- **Docs image or data**: a spec in `e2e/shots/`, run with
  `pnpm --filter @project/e2e shots`.
- **Demo video**: a spec in `e2e/demo/`, or a `tests/` spec run with
  `pnpm --filter @project/e2e demo`. `demo/` holds recordings that depend on an external
  site or nondeterministic timing, and never runs in `pnpm verify`.
- **Behavior coverage**: a spec in `e2e/tests/`, run with
  `pnpm --filter @project/e2e test` (part of `pnpm verify`).

Reuse `e2e/scenarios/` for the flow. A scenario performs steps and asserts nothing. Specs
add assertions, capture, or both.

## Steps

1. Read the docs section the media illustrates. Note the UI state for each step.
2. Reuse or add a scenario. Keep mode-specific behavior out of it.
3. Add a spec.
   - Screenshots: measure with `boundingBox()` and capture a clipped
     `page.screenshot`; see `paddedScreenshot` in `shots/mining-in-depth.spec.ts`.
   - Build plain docs images with the `Screenshot` component. For a composed figure
     (simulated browser chrome, spotlight) use a small docs component that renders the real
     screenshot plus a drawn layer. Never paint fake product UI into the PNG.
   - Measure overlay geometry in the spec and write it to `docs/src/generated`; import the
     JSON in the MDX so the overlay cannot drift from the image.
   - Video: perform the flow, then in demo mode close the page before
     `video.saveAs()`, and crop with `cropVideo()` from `fixtures/video.ts`.
4. Run the spec and check the artifact: dimensions, duration, and that no transient UI is
   missing or clipped. Add an assertion for anything a screenshot depends on.
5. Wire it into the MDX with `Screenshot`, `Video`, or the composed figure at the artifact's
   native width. Add `maxWidth: '100%'` to composed figures; plain screenshots are fixed
   width by convention.
6. Verify with `pnpm --filter asbplayer-docs run build:en`.

## Composed docs figures

- **Simulated browser toolbar**: browser chrome cannot be captured, so draw it around a
  real screenshot. For the extension popup, open `popup-ui.html` at 600px wide, hover the
  `Side Panel` button, wait for `getByRole('tooltip')`, then crop below the tooltip and
  past the popup's midpoint. Draw the toolbar with the selected asbplayer action (a circle
  about 1.5x the action box), the outlined extensions puzzle to its right, and the popup's
  right edge under the selected action. A slight overlap and hairline border keep the popup
  visually attached. Mark the drawn toolbar `aria-hidden`; the `<img>` alt describes the
  real content.
- **Spotlight**: dim the screenshot everywhere except a soft gradient around the point of
  interest. Write the button's center and radius as a JSON map, then render an SVG radial
  gradient in image coordinates in a docs component; `viewBox` scaling keeps it aligned at
  any width. Keep it subtle: a smooth opacity ramp to about 0.4, radius about 3x the
  button, and no flat clear disk or ring, which reads as an artificial highlight. Sanitize
  `useId()` before using it in `url(#id)`.
- MDX supports JSON imports from `@site/src/generated`.

## Demos

- The demo fixture injects `fixtures/cursor.ts`. Playwright's mouse is invisible, so the
  cursor is a DOM element. Make it a manual popover (`popover="manual"` plus
  `showPopover()`) so overlay iframes and dialogs cannot paint over it.
- Build the cursor SVG with `createElementNS`. YouTube enforces Trusted Types, so
  `innerHTML` throws there. Use a pointer with a tail, not just an arrowhead.
- The subtitle picker is a `srcdoc`/`about:blank` iframe, which does not receive
  `context.addInitScript`. Inject `injectCursor` into that frame with `frame.evaluate`, and
  hide the top-page cursor while the dialog is open; a top-page cursor freezes when the
  pointer moves over an iframe.
- `mouse.move({ steps })` dispatches all intermediate moves in one task, so the DOM cursor
  paints only the final position. Demo `slowMo` also adds long gaps. Animate pointer moves
  with CDP `Input.dispatchMouseEvent` about every 16ms and an ease-in-out curve; use
  pressed/released events for clicks, and set `button: 'left', buttons: 1` on drag moves.
  CDP input bypasses `slowMo`.
- Avoid `ext.step()` (800ms pause) in a visible section, and keep the final hold short.
  A cursor that teleports and sits still reads as robotic.
- `cropVideo()` seeks after the input for frame-accurate trims. Seeking before the input
  starts at the preceding keyframe and can be seconds early.
- A recording's timeline can begin before the test body's timestamps. Derive the trim lead
  from the first frames of the output, not only from test-body times.

## YouTube demos

- Set the UI language with the `PREF` cookie (`hl=en`) and an `Accept-Language` header; the
  `hl` URL parameter can be stripped. The browser locale does not control YouTube's UI.
- YouTube's WEB timedtext URLs can return empty bodies to automated sessions, including to
  YouTube's own player. Fetch the track through the Android InnerTube client
  (`youtubei/v1/player`, client `ANDROID` 20.10.38) and fulfill the extension's
  `**/api/timedtext**` request with that YTSRV3 XML via `page.route`.
- Caption tracks initialize during playback. Play, then wait for
  `#movie_player.getAudioTrack().captionTracks`, before opening the picker.
- Theater mode (`.ytp-size-button`) widens the player so the 600px picker sits over it
  instead of half over the sidebar.
- The side panel is browser chrome. Open the picker from the extension service worker with
  `chrome.tabs.query` plus `chrome.tabs.sendMessage(tabId, { sender:
  'asbplayer-extension-to-video', message: { command: 'toggle-video-select' } })`, which is
  what the panel's Load Subtitles button sends.

## Focus states

- MUI text buttons have no outline. Their focus-visible feedback is the ripple, triggered by
  the `focusVisible()` action. Use the product's keyboard path instead of faking a ring.
- In the Anki dialog, filling a field blurs the export button. The quick-select shortcut
  (`Meta+Shift+Enter` on macOS, `Alt+Shift+Enter` elsewhere; the handler accepts either
  Meta or Alt) focuses the last-used export action. Re-trigger it before capture and assert
  the button is focused.

## Pitfalls

- The controls overlay exists only when subtitles are loaded and the video is paused.
- `page.setViewportSize` resizes the shared window and distorts recordings. Pass
  `panelViewport` only when a panel-sized page is the artifact.
- `video.saveAs()` waits for the page to close. Close the page first.
- The overlay control carousel advances only on fractional wheel deltas.
- Element screenshots include parent-page overlays above an iframe, such as snackbars.
  Wait for transient UI through a stable hook, for example
  `[data-alert-key="app-alert"]`.
- Extension media capture needs an `activeTab` grant that automation cannot provide.
  Mine a video file in the web app to capture the frame and audio.
- Headed runs do not render the extension's Anki dialog UI. Record demos headless.
- If a locator for an icon button fails, add an `aria-label` to the control and use
  `getByLabel`, rather than falling back to icon internals or CSS classes.
- Only build the `en` docs locale while translations are out of date, and do not run
  `scripts/check-docs-i18n.ts` in that period.
