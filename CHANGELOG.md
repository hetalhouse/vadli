# Changelog

## 0.1.0 (unreleased)

- **JSON photo feed as a source:** `feed: '<url>'` loads the photos from a JSON file: Media RSS as JSON (the ImageCloud fiddle's `photo-album.json`) or a plain list; relative picture URLs resolve against the file; stable ids. `parseFeed()` / `fetchFeed()` are exported. The demo takes `?feed=`
- **Monorepo, like ag-grid's `packages/`:** npm workspaces with one folder per npm package, named after it: `packages/vadli` (the core), `packages/vadli-react`, `packages/vadli-angular`. The demo, the Playwright tests, the scripts and the workflows stay at the root. The Pages deploy installs only the core's dependencies
- **Framework wrappers:** `@hetalhouse/vadli-react` (component + `useVadli()` hook; works in Next.js App Router as a client component) and `@hetalhouse/vadli-angular` (standalone component, signal inputs, runs outside the zone), in `packages/`, each peer-depending on the core. `sampleItems(n)` (exported from the core) gives placeholder photos with no Drive key
- **Fix:** `import '@hetalhouse/vadli/style'` pointed at `dist/vadli.css`, which the build never wrote (it writes `dist/style.css`), so it would have failed for every user after publishing; the manifest now points at the real file, ships a type declaration for the subpath, and `npm run check:package` (run in CI) fails if any manifest path is missing
- **Fix:** `destroy()` now removes the header icons (they were left behind and stacked up on every re-create) and every `vadli--*` class / custom property it set, so the element can be reused (what a framework re-mount does)
- 3D contact sheet (prototype, `src/view3d.ts` + `demo/view3d.html`): the photos on a curved CRT panel in a cathode stage, with scroll, lens, a click-to-fly viewer panel and keyboard stepping; `VadliItem.texture` + `fetch-album.mjs --thumbs` give Google Photos albums same-origin textures; cathode, three and vue are optional peers; layout maths in `src/photowall.ts`
- Google Photos shared albums as an alternative source to Drive folders (unofficial, build-time): `fetchAlbum(link)` + `scripts/fetch-album.mjs` write `album.json`; the demo, share pages and deploy workflow (`ALBUM_URL`) use it. Album photos display and download one at a time but can't go in the picks .zip (no CORS); `VadliItem.download` / `corsFetch`; `sizedThumb` resizes Photos URLs; share-page preview images come from the item
- Drifting cloud of photos and videos from one or more public Google Drive folders
- Click to expand in place; videos play (Drive embed fallback)
- Share link + `#m=<id>` deep links; back button collapses
- Contact sheet and picks view are now a fabric.js editor: photos lined up in a grid you can move, resize, delete and Reset (mouse and touch), remembered per device; fabric loaded lazily as an optional peer dependency; plain still grid with `editor: false` or if fabric can't load; `editor` / `sheetMaxLoaded` options, `sheet` on the instance
- Contact sheet / picks editor: deleting a photo also unpicks it (the menu count and the zip no longer keep a photo you can't see)
- Contact sheet / picks editor: **↺ Restore** puts one edited photo back at its grid spot and original size (shown only for a changed photo); **Reset** lights up and counts edited photos ("Reset (3 edited)", in the bar and the menu); "N edited" hint when nothing is selected. Selecting/picking is not an edit
- Contact sheet / picks editor: the selected (or resized) photo comes to the front and stays there (stacking saved with the layout); every photo has a tappable pick circle again, and ☰ → Select photos works on the sheet (a tap on a photo toggles its pick); the pending layout save is flushed when you leave the sheet
- The expanded photo's buttons are standard icons (select, share, download, close): four 44px targets that fit a 320px iPhone, with accessible names and tooltips; the select circle fills in when selected
- One ☰ menu replaces the loose buttons (View, Select photos, Music, Picks); button badge = picks, ♪ while playing; docked, closes on outside tap/Escape; steps aside for an expanded photo; phone-fit layout (fixed to the visible screen, safe-area insets, 44px targets)
- Select mode: tap photos to toggle them instead of opening them ("Tap photos to select · Done")
- Soundtrack: `soundtrack` (tracks or a JSON url), `soundtrackLink`, tap-to-play (no player on screen), shuffle, auto-advance, skip failures, Media Session; `scripts/build-soundtrack.mjs` turns an Apple Music playlist into 30-second previews; replaces the Apple embed player
- Expanded photo: a big (44px) selection circle on the photo itself, tap to select/unselect (the top bar's Select button still works)
- Selection badge: scales with the preview (16-24px) instead of a fixed 24px; on touch screens it is always visible but small (14-20px) so selection is never hidden; hidden on the expanded photo (Select is in the bar)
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
