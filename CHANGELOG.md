# Changelog

## 0.1.0 (unreleased)

- Drifting cloud of photos and videos from one or more public Google Drive folders
- Click to expand in place; videos play (Drive embed fallback)
- Share link + `#m=<id>` deep links; back button collapses
- Soundtrack: an Apple Music link (`soundtrack` option, `VITE_SOUNDTRACK` in the demo) adds a docked "♪ Music" control with Apple's player: loaded only when first opened, keeps playing when collapsed, tucks away while a photo is expanded; `appleMusicEmbed()` validates links
- Expanded photo: a big (44px) selection circle on the photo itself, tap to select/unselect (the top bar's Select button still works)
- Selection badge: scales with the preview (16-24px) instead of a fixed 24px; on touch screens it stays off drifting previews until one is lifted or picked (the still grids keep a small 14-20px one); hidden on the expanded photo (Select is in the bar)
- Removed the "Open in Drive" button from the expanded view (Select, Share, Download and Close remain)
- Total count always visible top-left ("449 photos", "8 of 449" in picks/shared views; `showCount` option)
- Share links with a preview image: `scripts/build-share-pages.mjs` writes one tiny page per photo (Open Graph/Twitter tags + redirect into the app), `shareLink` option, `buildSharePage()`, 404.html fallback, daily rebuild in the demo workflow
- Click-to-front: a drifting preview partly hidden behind another is lifted to the front on the first click, expanded on the second
- Throttle-proof image loading for the cloud too: 6 at a time, retry with backoff, adaptive concurrency (one failure halves it for everyone, clean streaks restore it), "retrying…" note, tiles that can't load swap to another photo; options `imageConcurrency` / `imageRetries` / `imageRetryDelay`
- Fix: a recycled drifting tile could pick a photo already on screen
- Contact sheet view: every photo, still, uncropped, scrolling; thumbnails load as they scroll into view, 6 at a time, with retry/backoff (Google 429s bursts); `view` option, `setView()`, `#v=sheet` links
- Previews scale with the screen (`scale: 'auto'`, `maxScale`): current sizes are the minimum, larger windows get bigger tiles, grid cells and sharper thumbnails; live on resize
- Picks and shared selections open as a still, scrolling grid (the drifting cloud is for browsing everything)
- Picks: tick photos, view/share/download just those (shared-selection links, browser-side .zip), remembered per device
- `background` / `backgroundDim`: use an image (Drive file id or URL) behind the cloud
- Demo app with generated sample tiles when no Drive key is set
