# Changelog

## 0.6.0 (2027-01-02)

All three packages move together; the wrappers' peer range moves to `^0.6.0` (for 0.x versions a caret does not reach the next minor). 0.5.0 was never published: this release carries everything since 0.4.0.

- **Guest uploads.** A guest can add photos and videos from their phone, with no account: an **Add your photos & videos** item in the ☰ menu (and a link at the end of the contact sheet) opens `upload.html`, which sends the files straight to a private Google Drive folder through a small Apps Script (`scripts/guest-upload.gs`), and says they will be added once Hetal and Brady have reviewed them. Library: a `contribute: { label?, href }` option (the menu item and sheet link; only http(s), mailto and relative links). Set up per the README (`VITE_UPLOAD_URL`); without it there is no button
- **The menu (☰) is the last button in the header** (far right, after every other icon). The share icon, which had the corner, now sits just left of it, in the header's row (on a phone the menu is in the bottom bar, so the share icon still has the top-right corner to itself)
- **The Picks page fills the screen and reads the same on every day.** A handful of picks were a few 168px thumbnails in a corner of a big window: the grid now picks the columns that give the biggest tiles for the room (lots of picks keep the usual grid). And with the days as a filter, the page was labelled with the current day ("Welcome party · 3 of 49 videos" on Friday, "Wedding day · 3 of 449 photos" on Saturday), which made the one list look like two: picks are from the whole album, so it says "Your picks" and "3 of 84 items" (no day name under it, the total is the album's) wherever you are
- **Fix: the header's icons no longer show through behind the open photo's buttons** (a mouse-and-keyboard screen: the view toggle sat under Share and the music button under Download, so each button looked doubled). They are hidden while a photo is open, as on a phone
- **One album, filtered by day (B).** The demo's Friday and Saturday were two viewers; now they are ONE, with Friday / Saturday / **All** as a filter. Picks, the share icon and the links work across the whole album (send a Saturday photo and a Friday clip in one go; a picked photo counts on every day); a link to a Friday clip opens on the Friday tab; every day keeps its heading and its own playlist ("All" plays Saturday's). Library: `groups` (Drive folders in named groups), `group`, `VadliItem.group`, `setGroup(group | null)` (rebuilds the cloud / sheet, closes an open photo; the counts and words follow the group) and `setSoundtrack(src, link)` (replaces the playlist and stops what was playing; the same source again does nothing). The second viewer, `#app-friday` and `window.vadliFriday` are gone
- **The pick circle stays, but only on a photo that has loaded** (it used to show on blank tiles, before the photo arrived). Tap or click the circle to pick the photo; a tap on the photo itself opens it. A picked photo's circle is filled in and the photo has the accent border (in the contact sheet too). On a touch screen the circle is always there; with a mouse it shows when the pointer is over the photo. Holding a finger on a photo, Shift-clicking it (⌘ on a Mac, Ctrl elsewhere) and the open photo's check button still pick too; the one-time hint on the contact sheet now points at the circle. The open photo has its big (44 px) circle again, top left: tap to pick, tap again to unpick (on a video it sits in the top right corner, because the top left is where a phone puts the video's own full-screen button; in full screen it is hidden); the bar's check button does the same. Tiles carry `aria-selected`
- **Demo: the picks page is a plain grid** (no moving or resizing photos there: the canvas editor is off). `?editor=picks` brings it back; the library's default is unchanged
- **Fix: a video no longer plays on, hidden, when the demo's day tab is switched** (the ceremony film kept playing with its sound behind the other day, and its viewer stayed open with `#m=` in the address). Leaving a day now closes what is open on it. In the library: `collapse()` already stops a video; the demo just did not call it
- **A video that never gets going falls back to Drive's own player:** if the file has not even reported what it is after 15 seconds of loading (a stalled load showed a black frame and a spinner for ever), the Drive embed takes over, as it already did on an error. A browser that holds loading back until Play (low-power mode) is left alone

## 0.5.0 (2026-12-31)

All three packages move together; the wrappers' peer range moves to `^0.5.0` (for 0.x versions a caret does not reach the next minor).

- **Share, as a header icon and as files:** a share icon at the far right of the header (every screen; the other icons move left of it) with the count of what is picked. Picked photos and videos are sent **as the pictures themselves** through the browser's share sheet (Messages is one of a phone's choices), not as a link to the picks page; with a photo open it sends that photo (the bar's Share button does the same); with nothing picked, the album's link. They are fetched in the background as they are picked so the sheet opens at the tap. Up to 10 files of 25 MB at once (the first 10, with a note); a long video or a photo a script cannot read goes as a link in the text; if the phone has withdrawn permission by the time the files are ready it says "Ready: tap Share to send". A browser that cannot send files copies the link as before. The menu's "Share picks" is now "Share picks as a link"
- **A shared video now has a page and a preview.** Share pages (what a pasted link unfurls from) were made only for the photos folder, so a link to the ceremony film or a Friday clip was a 404 with no preview. `scripts/build-share-pages.mjs` takes `--extra-folders` / `EXTRA_FOLDERS` (pages for more folders without putting them in the links' `?f=`), the demo's deploy passes each day's folders, a video's page says "A video shared with you" / "Open it in Vadli to watch it.", and the album's preview counts "448 photos and 50 videos"
- **Demo: a shared link to our own album opens the whole site** (header, day tabs, the occasion's details, no file name), not the plain viewer; a link to somebody else's folders is still shown plain
- **The Select button is gone, and so is the mode behind it.** Visitors found it unintuitive and unnecessary: a photo's circle already picks it. Now the circle is the way to pick (bigger on touch screens, 22 to 28 px) and **holding a finger on a photo picks it too** (450 ms, a small vibration where there is one; the tap that ends the hold does not open it). A tap on a photo always opens it: there is no picking state, no "N picked · Done" pill. The count rides on the share icon and the heart. The Select tab, the menu item and the footer link are removed. The opt-in editor sheet (`editor: 'all'`) keeps its circles and edit bar

## 0.4.0 (2026-12-28)

All three packages move together; the wrappers' peer range moves to `^0.4.0` (for 0.x versions a caret does not reach the next minor).

- **Full screen on touch screens (`immersive`, default true):** tap an expanded photo and everything but the photo goes (bar, arrows), and the photo fills the whole box; tap it, the black around it, press Esc or use the back gesture to return. Where the browser can take an element full screen (Android, iPad) it takes the whole screen too (the iPhone allows that for a video only, so there it is the photo on black inside the page). New callback `onImmersive(on)` so a page can hide its own header meanwhile; a video keeps its own controls (the Drive-embed fallback is now allowed to go full screen too). A one-time hint tells a first-time visitor
- **The selection circle goes with the other controls in full screen** (it sat on a corner of the picture)
- **Fix: while a photo is open, a tap on the black around it could land on the selection circle of a photo you could not see** (the circles of the faded tiles set `pointer-events: auto` for themselves) and pick it

## 0.3.3 (2026-12-28)

All three packages move together (the wrappers' peer range `^0.3.0` already covers it).

- **Previous / next beside an expanded photo use the same arrows:** big white, see-through chevrons with a drop shadow (no box), on the left and right, level with the photo's middle (they were round buttons centred in the window), fading to a faint hint after 15 seconds of no activity like the others
- **Fix: an expanded photo is centred in the free space when the box does not start at the top of the page** (the page's own bar above the album pushed it down by that bar's height)

## 0.3.2 (2026-12-28)

All three packages move together (the wrappers' peer range `^0.3.0` already covers it).

- **Fix: the contact sheet's arrow was pushed to the right edge when the line under the title is long** (0.3.1 cleared the widest line of the whole title block, and a date-and-place line such as "Saturday, September 19, 2026 · Asheville, North Carolina" runs nearly the width of a phone, so the arrow ended up on its last word). It now lines up with the title's first line only, so it stays centred and moves right only if the title itself reaches the middle. The nudge animation is a little smaller too

## 0.3.1 (2026-12-28)

All three packages move together (the wrappers' peer range `^0.3.0` already covers it).

- **The contact sheet's arrow moved into the title band.** It floated over the first row of photos while the band above them was empty; now it sits in the band, centred (like the cloud's arrow at the bottom), covers no photo, and, as the band does not scroll, is there however far down the sheet is (before, it stepped aside once you had scrolled). A long title or date line moves it right just far enough to clear the words

## 0.3.0 (2026-12-28)

All three packages move together; the wrappers' peer range moves to `^0.3.0` (for 0.x versions a caret does not reach the next minor).

- **Arrows between the cloud and the contact sheet:** the bottom handle is now a big white, see-through arrow with a shadow (the count, "449 photos", under it), and the contact sheet has one at the top to go back, so the way back is no longer an invisible pull-down. Tap or drag either. A finger sees the arrow point the way it goes (up, then down); a mouse the way it scrolls (down, then up). After 15 seconds of no activity they fade to a faint hint and come back at the next touch. Part of `handle` (default true)
- **`showName` option:** `false` takes the file's name (`IMG_4821.jpg`) out of the bar over an expanded photo or video; it stays as the picture's alt text for screen readers. Default true

## 0.2.1 (2026-12-26)

All three packages move together (the wrappers' peer range `^0.2.0` already covers it).

- **Two albums no longer overwrite each other's saved picks.** Every `items`-based instance filed its picks and sheet layouts under the single key `items`; the key is now derived from the list (folders and feeds already had their own). New option `storageKey` to name it yourself
- **The words follow the album:** an album of videos says "Select videos", "‹ All videos", "Back to all videos" (photos still say photos, a mix says items)
- **Fix: an instance hidden with `display:none` and shown again came back with all its tiles squeezed against the top.** A hidden box is 0 × 0, and the resize handler laid the tiles out in it (the drift then carried them into the empty box); nothing spread them out again. A zero size is now ignored: the layout is kept and the next real size re-fits it. Affects any tabbed / collapsible use (found on the demo's Photos / Videos tabs)

## 0.2.0 (2026-12-26)

All three packages move together (the wrappers' peer range is `^0.2.0`: for a 0.x version a caret does not reach the next minor).


- **Video autoplay works in Safari / on iPhone:** it asks to play at once instead of waiting for `canplay`, which Safari never sends before it is asked to play (caught on the real clips before the first publish of this feature)
- **Video playback:** a video that is opened now **plays** (and **loops** when it is short, 15 s or less), instead of waiting for the play button. New `video: { autoplay, loop, muted }` option. The tile's ▶ badge shows the clip's length ("▶ 0:03"; `VadliItem.duration`, filled from Drive)
- **Two (or more) instances on one page:** the keyboard now belongs to the instance the visitor last used, and a hidden one never reacts. Set `syncUrl: false` on all but one

## 0.1.0 (2026-12-22): first release

- **Fix: Select read as "Done" the moment it was pressed.** The Select tab's caption flipped to "Done" next to a second "Done" in the pill, with nothing picked yet, so it looked finished. The tab now says **Selecting** (a state), the pill counts ("Tap photos to select" → "3 selected") and holds the one **Done**, and the menu / end-of-sheet button says **Stop selecting**
- **Fix: with a mouse the footer could not be reached.** The cloud has nothing to scroll, so the contact sheet (and the footer at its end) could only be found through the menu. Scrolling down (wheel, ↓, Page Down, End, Space) in the cloud now leads on into the sheet; a fresh scroll up at its top returns; the handle shows on desktop too (▼); End / Page Down / Home scroll the sheet. `handle: false` turns it all off
- **A brand line:** "Made with Vadli · hetalhouse.github.io ↗" is the last thing at the end of the contact sheet and at the bottom of the ☰ menu, linking back to https://hetalhouse.github.io/. New option `brand` (default on; `{ label, href }` to change it, `false` to remove it); `resolveBrand` is exported
- **A bottom bar on phones:** on touch screens the quick actions (Sheet / Cloud, Select, Picks, Play, More) are a labelled bar along the bottom instead of small icons at the top right. New option `tabs` (default true; `false` keeps the icons at the top)
- **Fix:** an expanded photo that is picked (the ✓ in its bar, or picked before it was opened) was drawn *under* the black viewer backdrop, dimmed to nearly nothing. The open photo is now always above the backdrop
- **Fix:** picking an expanded photo with its ✓ (or anything else that changes the end of the contact sheet) shrank the open photo into its grid cell under the black backdrop: black screen, photo gone. The grid layout now leaves the open photo alone
- **A phone's first minute** (from a first-time visitor who dragged and found nothing): dragging the drifting cloud pans it with depth and a glide; a "448 photos ▲" handle at the bottom (tap, or drag up) opens the contact sheet, pulling down at its top returns; a one-time hint says so (touch screens only; `handle: false` turns it off)
- **The expanded photo fills the screen:** an opaque backdrop, the photo as large as it can be uncropped (edge to edge on a phone), swipe left / right, ‹ › buttons and the arrow keys for the previous / next photo
- **The end of the contact sheet carries the menu's links** (Cloud view, Select photos, Your picks, Share picks, Download .zip, Play music, Share album), then the footer note
- **Share album / Share this view**, and a **link preview for the contact sheet**: `buildViewSharePage`, `renderAlbumSharePage`, the `shareViewLink` option, `shareViewUrl()`; `build-share-pages.mjs` writes `s/sheet/` and adds preview tags to the site's own `index.html`
- **The plain contact sheet is now in the album's order** (it was shuffled on every visit, like the cloud)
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
