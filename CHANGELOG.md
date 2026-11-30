# Changelog

## 0.1.0 (unreleased)

- Drifting cloud of photos and videos from one or more public Google Drive folders
- Click to expand in place; videos play (Drive embed fallback)
- Share link + `#m=<id>` deep links; back button collapses
- Total count always visible top-left ("449 photos", "8 of 449" in picks/shared views; `showCount` option)
- Throttle-proof image loading for the cloud too: 6 at a time, retry with backoff, adaptive concurrency (one failure halves it for everyone, clean streaks restore it), "retrying…" note, tiles that can't load swap to another photo; options `imageConcurrency` / `imageRetries` / `imageRetryDelay`
- Fix: a recycled drifting tile could pick a photo already on screen
- Contact sheet view: every photo, still, uncropped, scrolling; thumbnails load as they scroll into view, 6 at a time, with retry/backoff (Google 429s bursts); `view` option, `setView()`, `#v=sheet` links
- Previews scale with the screen (`scale: 'auto'`, `maxScale`): current sizes are the minimum, larger windows get bigger tiles, grid cells and sharper thumbnails; live on resize
- Picks and shared selections open as a still, scrolling grid (the drifting cloud is for browsing everything)
- Picks: tick photos, view/share/download just those (shared-selection links, browser-side .zip), remembered per device
- `background` / `backgroundDim`: use an image (Drive file id or URL) behind the cloud
- Demo app with generated sample tiles when no Drive key is set
