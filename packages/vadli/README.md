<p align="center"><img src="https://raw.githubusercontent.com/hetalhouse/vadli/main/assets/icon.svg" alt="Vadli" width="128" height="128"></p>

# Vadli

Turn a Google Drive folder of photos and videos into a slowly drifting cloud.
Click anything to expand it in place, play videos, and share a link that opens
that exact photo or video for someone else.

*Vadli* is from the Gujarati *vādal*, "cloud". Part of [hetalhouse](https://github.com/hetalhouse).

## Quick start

```bash
npm install @hetalhouse/vadli
```

```ts
import { createVadli } from '@hetalhouse/vadli'
import '@hetalhouse/vadli/style'

createVadli(document.getElementById('app')!, {
  apiKey: 'YOUR_DRIVE_API_KEY',
  folders: ['FOLDER_ID_1', 'FOLDER_ID_2'],
  recursive: true,
})
```

The container needs a size (e.g. `height: 100vh`). No Drive key yet? `items: sampleItems(40)` (also exported) gives it
generated placeholder photos to run on.

## React, Next.js and Angular

The control is framework-free; thin wrappers for the big frameworks live next to it in [`packages/`](https://github.com/hetalhouse/vadli/tree/main/packages), each its own npm
package (peer-depending on this one), and each with a live example in the
[fiddles gallery](https://bradyhouse.github.io/fiddles/).

| Framework | Package | Use |
|---|---|---|
| React 18 / 19 | [`@hetalhouse/vadli-react`](https://www.npmjs.com/package/@hetalhouse/vadli-react) | `<Vadli items={…} header={…} />` or the `useVadli()` hook |
| Next.js (App Router) | the React package | a client component: it renders an empty box on the server and starts in the browser |
| Angular 19+ | [`@hetalhouse/vadli-angular`](https://www.npmjs.com/package/@hetalhouse/vadli-angular) | `<vadli [options]="…" (expand)="…" />` (standalone component, signal inputs, runs outside the zone) |

```tsx
import { sampleItems } from '@hetalhouse/vadli'
import { Vadli } from '@hetalhouse/vadli-react'
import '@hetalhouse/vadli/style'

const items = sampleItems(40) // or: apiKey + folders
export const Album = () => <Vadli items={items} header={{ title: 'My album' }} style={{ height: 480 }} onExpand={(item) => console.log(item.name)} />
```

The wrappers keep the control in step with their props: `header` / `title` / `footer` / `view` change the running control,
event callbacks always call the latest function, any other option change creates it again (so keep `items` / `folders`
stable), and it is destroyed on unmount (safe under React StrictMode).

## Drive setup

1. In Google Cloud Console, create a project and enable the **Google Drive API**.
2. Create an **API key**. Restrict it to the Drive API and to your site's HTTP
   referrers. It ships in the client bundle, so the restriction is what protects it.
3. Share each folder **Anyone with the link → Viewer**. The folder ID is the last
   part of its URL: `drive.google.com/drive/folders/<FOLDER_ID>`.

Private folders are not supported yet (see Roadmap).

## A JSON photo feed (another alternative to Drive)

Point `feed` at a JSON file and the photos come from it, with no Drive key:

```ts
createVadli(el, { feed: 'https://example.com/album/photo-album.json' })
```

Two shapes are understood, and relative picture URLs resolve against the JSON file's own address, so a feed and its pictures
can sit side by side:

- **Media RSS as JSON** (a Picasa / Google Photos album feed after an XML-to-JSON pass): `rss.channel.item[]`, each with a
  `title` and `media:group` → `media:content` whose `$` holds `url`, `width`, `height` (a `media:thumbnail` is used for the
  small tile if there is one). This is the shape of the ImageCloud fiddle's
  [`photo-album.json`](https://bradyhouse.github.io/fiddles/f/svg/fiddle-0027-ImageCloud/photo-album.json), and the
  framework examples in the fiddles gallery load that very file.
- **A plain list:** an array (or `{ items }` / `{ photos }` / `{ images }` / `{ entries }`) of `{ url, title?, width?, height?, thumb? }`.

The file must be same-origin or send CORS headers (GitHub Pages does). The same parser is exported for other uses:
`parseFeed(json, baseUrl)` and `fetchFeed(url)` return `VadliItem[]` (handy to prepare data on a server, e.g. in a Next.js
Server Component). Ids are made from the picture's URL, so they stay the same between visits and picks and share links keep working.
The demo takes `?feed=<url>` to try one.

## Google Photos album (alternative to Drive)

Most people's photos are in Google Photos, not a Drive folder. Vadli can read a **shared album** instead. Google closed
its Photos API to this in 2025, so this reads the same data the album's share page does. It is **unofficial and best
effort**: if Google changes the page, the fetch fails with a clear error (Drive remains the supported path).

Share the album ("anyone with the link"), then fetch it at **build time** (a browser can't: cross-origin rules block it):

```bash
npm run build
node scripts/fetch-album.mjs --album https://photos.app.goo.gl/XXXX --out demo/public/album.json
```

That writes `{ title, items }`. The demo loads `album.json` when it is next to the page and `VITE_ALBUM=1` is set at build (or `?album` locally); the album's title becomes the heading, and
the library takes the items directly: `createVadli(el, { items })`. In the deploy workflow, set the repo variable
`ALBUM_URL` to the album link: the daily rebuild refetches it, so new photos appear on the next run, and share pages
(link previews) are generated from the same file. Either link form works (`photos.app.goo.gl/...` or
`photos.google.com/share/...`). In code: `fetchAlbum(link)` returns `{ title, items }`.

What differs from Drive:

- **Photos only.** Videos in an album would show as a still frame (untested).
- **No zip.** Google's image servers send no CORS headers, so a script can't read the images: they display, and each
  can be downloaded one at a time from the open view, but "Download .zip" skips them (and says so).
- **Anyone with the page can see the photos**, as with a public Drive folder: the image URLs are in the published page.
- **Test on a real https origin.** Google rate-limits (HTTP 429) image requests whose Referer is `http://localhost`,
  so a local demo can show many broken tiles that don't happen on the deployed site.

## 3D contact sheet (prototype)

The photos as one curved CRT screen in a three.js scene, built on [@hetalhouse/cathode](https://github.com/hetalhouse/cathode)'s
stage (`src/view3d.ts`, demo page `demo/view3d.html`). Wheel or drag scrolls the sheet, the cathode lens magnifies what the
pointer is over, a click flies the camera to a viewer panel (← → step, Esc closes), and right-click opens cathode's Display menu
(bend, scan lines, glow). Orbit and zoom the whole scene with the mouse.

```bash
npm run dev                      # then open /view3d.html (needs album.json or the Drive env vars, as the cloud demo does)
node scripts/fetch-album.mjs --album <link> --out demo/public/album.json --thumbs demo/public/thumbs
```

```ts
import { createView3D } from './src/view3d'
createView3D(document.getElementById('stage')!, { items, title: 'My album', curvature: 8 })
```

- **Optional peers.** It needs `@hetalhouse/cathode`, `three` and `vue`; the 2D cloud and contact sheet don't. It is deliberately not
  exported from the package entry yet, so nobody pays for it by accident. Shipping it as its own subpath is the next step.
- **Images become WebGL textures, so they must be CORS-readable.** Drive thumbnails are. Google Photos album images are not (they show in
  an `<img>` but a canvas drawn from them is tainted), so for an album run `fetch-album.mjs` with `--thumbs`: it downloads a same-origin
  copy of each 400px thumbnail and sets `item.texture` (23 MB for 576 photos, measured). The viewer then shows that 400px copy, so it
  is soft on a big screen; Drive items use the 1600px rendition.
- **Not in the 3D view yet:** picks / select / zip, share links, the move-and-resize editor, videos, and the deploy workflow does not
  fetch thumbnails. Touch drag-to-scroll is wired but untested on a phone.

## Options

| Option | Default | |
|---|---|---|
| `apiKey`, `folders` | | Drive source. Several folders are merged and de-duplicated. |
| `items` | | Skip Drive and pass `VadliItem[]` directly (tests, other sources). |
| `feed` | | A URL to a **JSON photo feed** (see below): the photos come from that file. |
| `groups` | none | Drive folders in named groups: `{ friday: [id], saturday: [id, id] }` (needs `apiKey`; `recursive` applies). It is still **one album** (one cloud, one set of picks, one share icon, links that open any item); each item gets a `group`, and `setGroup()` filters the album to one of them. Can be used with `folders` (those items have no group). |
| `group` | all | Start showing only this group. |
| `recursive` | `false` | Include subfolders, up to 5 levels. |
| `maxTiles` | `48` | Most tiles in the DOM at once; the rest cycle in as tiles drift off. |
| `speed` | `1` | Drift multiplier; `0` freezes. `prefers-reduced-motion` forces `0`. |
| `minSize` / `maxSize` | `90` / `240` | Long-edge size range in px **at scale 1 (these are the minimums)**. Bigger tiles are nearer: faster and in front. |
| `scale` | `'auto'` | Preview size multiplier. `'auto'` keeps the sizes above up to a ~1280×720 window, then grows previews with the window's area (about 1.5× at 1920×1080, 2× at 2560×1440) and re-adjusts if the window is resized. A number fixes it. Drift speed and the picks grid scale with it, and bigger tiles fetch sharper thumbnails. |
| `maxScale` | `3` | Ceiling for `'auto'`. |
| `background` | | Image behind the cloud: a Drive file id or an image URL. A file from your folders is removed from the cloud so it isn't shown twice. |
| `backgroundDim` | `0.55` | 0–1 darkening over the background so tiles stay readable. |
| `view` | `'cloud'` | `'cloud'` (drifting) or `'sheet'` (the contact sheet). Visitors switch from the ☰ menu; `?…#v=sheet` opens a link straight into the sheet. |
| `imageConcurrency` / `imageRetries` / `imageRetryDelay` | `6` / `3` / `1500` | Thumbnail loading: most at once, extra tries per image, first retry delay in ms (doubles). See below. |
| `title` | none | A heading for the page, like a photo-album title: large, top-left, with the photo count as a quiet line under it. The contact sheet and the still grid start below it. `setTitle(text)` changes it later (an empty string removes it). |
| `header` | none | `{ title?, subtitle? }`: the heading and a line under it, e.g. the date and place of the occasion (`title` is shorthand for `header.title`). `setHeader(h)` changes it later, `setHeader(null)` removes it. |
| `footer` | none | `{ text?, links? }`: a closing note. `text` is plain text (a blank line starts a new paragraph); `links` is `[{ label, href }]` (only `http(s):` and `mailto:` links are shown). It sits under the last row of the contact sheet and, so every view can reach it, in an **About** section of the ☰ menu. `setFooter(f)` / `setFooter(null)` change or remove it. |
| `brand` | `true` | The branding line, **Made with Vadli · hetalhouse.github.io ↗**, the last thing at the end of the contact sheet (below the buttons and your `footer` note) and at the bottom of the ☰ menu, so every view can reach it. `{ label, href }` changes the words and the link (http / https only); `false` removes it. |
| `showName` | `true` | Show the file's name in the bar over an expanded photo or video. A name like `IMG_4821.jpg` says nothing to a visitor: `false` takes it away (it stays as the picture's alt text, for screen readers). |
| `storageKey` | derived | What the visitor's saved picks and contact-sheet layouts are filed under (in their browser). By default it comes from the `folders`, the `feed` or the `items`, so each album on a page has its own; set it to share them between instances, or to keep them when the list changes. |
| `immersive` | `true` | On touch screens, a tap on an expanded **photo** hides everything but the photo (the bar and the previous / next arrows) and lets it fill the whole box; a tap on it, on the black around it, Esc or the browser's back gesture brings them back. Where the browser can take any element full screen (Android, iPad) it takes the whole screen too; an iPhone only allows that for a video, so there it is the photo on black inside the page. A video keeps its own player controls (with their full-screen button). A one-time hint tells a first-time visitor. `false` turns it off. |
| `tabs` | `true` | On touch screens: the quick actions (**Sheet / Cloud**, **Picks** with its count, **Play**, **More**) are a labelled bar along the bottom, where a thumb reaches, instead of small icons at the top right. `false` keeps the icons at the top. Does nothing on mouse-and-keyboard screens. |
| `handle` | `true` | Helps a first-time visitor find the way on. A big white arrow at the bottom of the cloud ("448 photos" under it) opens the contact sheet when clicked or tapped (or dragged), a matching arrow at the top of the sheet comes back, and a one-time hint says so. After 15 seconds of no activity the arrows fade to a faint hint (they still work, and return at the next touch). With a mouse and keyboard, **scrolling down** (the wheel, ↓, Page Down, End, Space) in the cloud leads on into the sheet, so its end (the footer) is reached by scrolling, and a fresh scroll up at the top returns to the cloud; in the sheet End, Page Down and Home scroll it. On touch screens: dragging the cloud pans it and pulling down at the top of the sheet returns. `false` turns all of it off. |
| `shareViewLink` | | `(view) => url`: the link "Share this view" / "Share album" copies. Give it a share page (below) and the link unfurls with a picture. |
| `showCount` | `true` | Show the total number of photos/videos top-left ("449 photos"; "8 of 449 photos" in a picks or shared view). |
| `shareLink` | | `(item) => url` for the Share button. Default is a `#m=<id>` link; give it a share-page URL to get link previews (see below). |
| `soundtrack` / `soundtrackLink` / `soundtrackLabel` | | Music for the site: a list of tracks (or the URL of a JSON file of them) played from **Play music** in the menu; an Apple Music link for "Open the full playlist"; and the word used in the menu (default "music"). See below. |
| `editor` / `sheetMaxLoaded` | `true` / `120` | Open the **picks view** in the fabric.js editor (`false` = the plain still grid there too; `'all'` also puts the full contact sheet in the editor), and how many pictures the editor keeps in memory. See above. |
| `selectable` | `true` | Visitors can pick photos: **hold a finger** on one, **Shift-click** (⌘ on a Mac, Ctrl elsewhere) with a mouse, or the check button when one is open. Tap or click the **circle** on a loaded photo to pick it. A picked photo's circle is filled in and the photo has the accent border. |
| `zipOriginals` | `false` | Zip downloads use full-resolution originals instead of the 1600 px rendition. |
| `shareBase` | current page | Base URL for share links. |
| `syncUrl` | `true` | Keep `#m=<id>` in the address bar; back button collapses. |
| `onReady` `onExpand` `onCollapse` `onError` `onSelectionChange` | | Callbacks. |
| `onImmersive` | | `(on: boolean) => void`: a photo went full screen (`true`) or the controls came back. Use it to hide your own page header while it lasts (an iPhone cannot hide the browser's chrome, but your header is yours to hide). |

`createVadli` returns `{ expand(id), collapse(), shareUrl(id), selection(), select(id), deselect(id), clearSelection(), showSelection(on), setView(view), view, items, destroy() }`.

Theme with CSS variables on the container: `--vadli-bg` (colour, also used for the background dim), `--vadli-fg`, `--vadli-accent`. The demo takes `?bg=<driveFileId or url>`.

## Share links

`https://your.site/page?f=<folderId>,<folderId>#m=<fileId>`

Opening it loads the same folders and expands that item. If the file isn't in
those folders, it is fetched directly by id. The **Share** button uses the
native share sheet where available, otherwise copies the link. Every id is
validated (`[A-Za-z0-9_-]{10,}`) before it is placed in a Drive query.

## Exploring with a mouse

The drifting cloud is a fixed view, so there is nothing in it to scroll: to get to the contact sheet (and its end, with your `footer` note and the brand line) a visitor with a mouse and keyboard just **scrolls down**. One notch of the wheel, or ↓ / Page Down / End / Space, opens the sheet, and carrying on scrolls it. The arrow at the bottom (pointing down, "448 photos" under it) says so and can be clicked. A scroll up that *starts* at the top of the sheet goes back to the cloud (one that merely arrives there on its momentum does not). Ctrl + wheel (zoom), an open menu, Space on a focused button and `handle: false` are left alone.

## Exploring on a phone

Out of the box a phone shows a drifting cloud, and a first-time visitor's instinct is to drag it. So:

- **Drag the cloud** and it follows your finger (nearer, bigger photos travel further, for depth); a flick keeps gliding and slows to a stop. A drag never opens the photo it started on; a tap still does.
- **An arrow at the bottom of the cloud**, pointing up, "448 photos" under it: tap it, or drag it up, and the contact sheet slides in. At the top of the sheet an arrow points down: tap it, drag it down, or **pull down** at the very top of the sheet, and you are back in the cloud. After 15 seconds of no activity the arrows fade to a faint hint; a touch brings them back.
- **A one-time hint** ("Drag to explore · swipe up for all photos") shows on the first visit and is gone at the first touch.
- **A bar along the bottom** with a word under each icon: **Sheet / Cloud** (it names where the next tap goes), **Picks** with a count (only once something is picked; **All** takes you back), **Play** (only if there is music) and **More**, which opens the rest of the menu as a sheet just above the bar. The handle, the hint and the picks editor's buttons sit above it; the end of the contact sheet has room for it; an expanded photo hides it. On a phone held sideways it slims down to icons.

Size the control to the *visible* area (`position: fixed; inset: 0`, or `height: 100dvh`): with `100vh` a phone browser's own toolbar covers the bottom of the page, and the bar with it.

These are for touch screens only (`(hover: none)`); `handle: false` turns off the handle, the hint and the pull-down, and `tabs: false` keeps the quick actions at the top right.

## The expanded photo fills the screen

Tapping or clicking a photo opens it on a black backdrop, as large as the screen allows without cropping it (edge to edge on a phone; a tall photo uses the screen's height), under the bar with its buttons. **Swipe left / right** (or the ‹ › buttons, or the arrow keys) for the previous / next photo, in the order the grid shows. Tap the backdrop, press Escape, or ✕ to close.

## The end of the contact sheet

The grids (contact sheet, picks, a shared selection) are in the album's order and end with the menu's links, so the bottom of the page is not a dead end: **Cloud view** (or **‹ All photos**), **Select photos**, **Your picks (n)**, **Share picks**, **Download .zip**, **♪ Play music**, and **Share album**; then the footer's note and links.

## Clicking in the cloud

Click a drifting preview to expand it in place. If it is partly hidden behind another preview, the **first click
lifts it to the front** (outlined, fully visible) and the **second click expands** it. Previews that aren't
covered expand on the first click, and in the grids (contact sheet, picks) there is no overlap, so one click expands.

## Header icons, and the picks view's header

The top-right has **quick icons** in front of the ☰ menu button, and which ones show depends on the screen width; the
menu drops whatever is already an icon, so it stays short:

| Screen width | Header icons | Left in the ☰ menu |
|---|---|---|
| 720 px and up | view switch (cloud ⇄ contact sheet), select photos, picks ♥ (with the count), play / pause music | share / download / clear picks, reset layout, about |
| 480 – 719 px | select photos, picks ♥ | the view switch, music, and the rest |
| under 480 px (phones) | picks ♥ (once you have picks) | everything else |

The picks ♥ shows how many you have picked, opens **your picks**, and becomes a way back while you are there. In the
picks view (and in a shared selection) the heading changes to **Your picks** (or **Shared selection**) with the
album's title under it, and a **back arrow** beside it returns to all the photos.

## An occasion's details: header and footer

For an album made for an occasion (a wedding, a trip), `header` puts a line under the title and `footer` adds a closing
note, both optional:

```ts
createVadli(el, {
  apiKey, folders,
  header: { title: "Hetal & Brady's Wedding", subtitle: 'Saturday, September 19, 2026 · Asheville, North Carolina' },
  footer: { links: [{ label: 'Our wedding website', href: 'https://withjoy.com/brady-and-hetal' }, { label: 'Photo album on Google Photos', href: 'https://photos.app.goo.gl/K2n7piUtZwePboKD6' }] },
})
```

The demo keeps its own wording in [`demo/site.ts`](https://github.com/hetalhouse/vadli/blob/main/demo/site.ts) (the date and place lifted from the couple's WithJoy site, and
two links: the wedding website and the Google Photos album; the pre-wedding hotel block / RSVP text is left out). It applies only to the real
album, not the generated sample tiles or a link to someone else's folders; `?subtitle=` overrides the subtitle.

## Picks: a fabric.js editor

**Contact sheet** (in the ☰ menu) shows *every* photo and video as a plain, still grid: ordinary page elements, so
a tap or click expands one. Pick the ones you like (hold a finger, or Shift-click), then **View picks**:
that opens just your picks on a [fabric.js](https://fabricjs.com) canvas, and **you assemble the sheet you want**.
(A shared selection someone sent you stays the plain grid; `editor: 'all'` puts the full contact sheet in the editor too.)

| | Mouse | Touch |
|---|---|---|
| **Select** | click; shift-click or drag a box for several | tap |
| **Move** | drag | tap to select, then drag (a swipe on anything else scrolls) |
| **Resize** | drag a corner handle (keeps the shape), or **＋ Bigger / － Smaller** | the same buttons, or the (finger-sized) corner handles |
| **Delete** | **Delete** button or the Delete key | **Delete** button |
| **Open big** | double-click | double-tap, or select it and **Open** |
| **Pick** | tap the **circle** on a photo (picked = filled ✓ + outline); or, once one is picked, tap more photos (or hold a finger on one); or **✓ Pick** in the edit bar | same |
| **Scroll** | wheel, PageUp / PageDown, Home / End | swipe |
| **Restore one photo** | select it and press **↺ Restore**: back at its own spot in the grid, at its original size (one tap; it shows only for a photo you have changed) | same |
| **Reset everything** | **Reset** in the edit bar or "Reset sheet layout" in the menu; asks twice (no pop-up). It lights up and says how many photos you have edited: "Reset (3 edited)" | same |

- **The photo you select or resize comes to the front**, over all the others, and stays there (the stacking is saved
  with the layout). A neighbour's circle is hidden wherever a bigger photo covers it, so you always touch the front one.
- **Delete takes a photo off the sheet and unpicks it.** It stays in Drive; **Reset** brings every deleted photo
  back (unpicked) and puts everything in the plain grid. The count shows it: "58 of 60 photos".
- **Your arrangement is remembered** on this device (per folder set); Reset forgets it. New photos added to Drive appear below what you've arranged.
- **Big albums are fine:** the canvas is only ever one screen tall, pictures load only near the screen (through the
  throttle-safe queue below), and the farthest ones are released (`sheetMaxLoaded`, default 120).
- **fabric is optional.** It is loaded (about 94 KB gzipped) only when the sheet is first opened, and it is an optional
  peer dependency: `npm install fabric@^7` next to `@hetalhouse/vadli`. With `editor: false`, or if fabric can't be
  loaded, the sheet is the plain still grid (each photo whole, click to expand, hold or Shift-click to pick).
- The first time you open **View picks** fabric loads once; later switches are instant.

## When Google throttles images

Google answers bursts of image requests with `429 Too Many Requests`: an HTML error page that the browser refuses
to draw as an image, so tiles silently stay empty. Vadli is built not to cause it, and to recover when it happens
anyway (cloud, contact sheet and picks all share this):

- Thumbnails load **six at a time**, never all at once.
- A failed one is **retried** up to three times with a doubling delay (plus jitter).
- One failure **halves the number allowed at once for everything**, and every three clean loads win a slot back, so
  a throttled server isn't kept hammered by neighbouring tiles retrying in parallel.
- While retries are pending a small note says **"Google is limiting image requests, retrying…"**.
- A drifting tile whose photo really won't load **swaps to another photo**; a grid cell shows "unavailable".

Tune with `imageConcurrency`, `imageRetries`, `imageRetryDelay`.

## Picks (selection)

Pick a photo (hold a finger on it, or Shift-click it; or the check button while one is open). A bar at the bottom then offers:

- **View picks** / **Show all**: your picks as a still, scrolling grid (no drifting); click one to expand it in place. Untick a cell to drop it from your picks (it stays in the grid until you leave the view).
- **The share icon** (far right of the header, on every screen): with photos or videos picked it sends **the pictures themselves** through the browser's share sheet (on a phone, Messages is one of its choices; on a phone the files are fetched in the background as they are picked, so the sheet opens the instant you tap), with the count on the icon; with a photo open (its own bar has the same button) that photo; with nothing picked, the album's link. One send is up to 10 files of up to 25 MB each; the first 10 go, with a note, and a video too long to send (over two minutes, such as a ceremony film) or a photo a script cannot read (Google Photos albums) goes as a link in the message instead. Pictures are the sizes shown when expanded (around 300 KB), not the originals (those are in **Download .zip**). A browser that cannot send files (most desktops) copies the link as before.
- **Share picks as a link** (in the menu): copies `…?f=<folder>#s=<id>,<id>,…`. Whoever opens it sees only those photos, in the same still grid, as a
  *Shared selection*, kept separate from their own picks; **Save to my picks** adds them. Links carry up to 100 ids.
- **Download .zip**: the picked photos, built in the browser (1600 px renditions by default, `zipOriginals` for full
  size). Videos are skipped (too big to hold in memory); download them one at a time from the open view.
- **Clear**.

Picks are remembered in the browser (`localStorage`, per folder set), on that device only.

## Share links that show the photo

A link like `…/vadli/#m=<id>` opens the photo, but pasted into iMessage, Slack or WhatsApp it can't show a preview:
the app that fetches previews doesn't run JavaScript and ignores everything after `#`. To get a preview, the link must
be a real page whose HTML names the image. Vadli generates one tiny page per photo:

```
https://you.github.io/vadli/s/<fileId>/?f=<folderId>
```

It carries Open Graph / Twitter tags (`og:image` is the photo, 1200 px wide, true aspect ratio) so the link unfurls
with the picture, and sends people straight into the app with that photo open (meta refresh + script).
The title is generic ("A photo shared with you"): file names are never put in a preview. Pages are `noindex`.

```bash
npm run build && npm run build:demo       # the script reuses the built library's Drive code
node scripts/build-share-pages.mjs --out demo-dist \
     --site https://you.github.io/vadli/ --folders <id>,<id> --key <driveApiKey> [--extra-folders <id>,<id>]
```

(`--extra-folders` makes pages for more folders (videos included) without putting them in the links' `?f=`; `--title`, `--description` and `--referer` are optional; every option also reads an env var: see the script header.
A referrer-restricted key needs a Referer, which Node doesn't send: the script sends your `--site`.)
Then point the Share button at them with the `shareLink` option:

```ts
import { buildSharePage, createVadli } from '@hetalhouse/vadli'
createVadli(el, { apiKey, folders, shareLink: (item) => buildSharePage('https://you.github.io/vadli/', { file: item.id, folders }) })
```

The demo's deploy workflow does all of this on every push **and once a day**, so photos added to Drive get their
pages. Until a new photo has its page, its link (`404.html` handles it) still opens the photo, just without a preview.
Need to know: previews fetch the photo from Google's servers, so it must stay shared "Anyone with the link", and
chat apps cache previews (they won't update if you swap the photo). Picks links (`#s=…`) and the contact-sheet view
link don't carry a preview image.

### A preview for the contact sheet (and the site itself)

**Share album** (and the menu's **Share this view**) copy a link to the contact sheet. As with photos, the link is only useful if
it is a real page: `…/s/sheet/`, an Open Graph page whose title is the album's, whose description counts the photos
("448 photos: the contact sheet. Tap one to open it.") and whose picture is one you choose, and which sends people on into the
sheet. `build-share-pages.mjs` writes it together with the photo pages, **and adds the same preview tags to the site's own
`index.html`**, so a plain link to the site unfurls too:

```bash
VITE_TITLE="My album" VITE_BACKGROUND=<driveFileIdOfThePicture> node scripts/build-share-pages.mjs --out demo-dist --site https://you.github.io/vadli/ …
```

(`--album-title` / `--image-id` do the same; the picture defaults to the first photo.) Hand the link to the control with
`shareViewLink: (view) => buildViewSharePage(site, { folders, view: view === 'sheet' ? 'sheet' : undefined })`; without it
the link is the page's own address with the view after the `#`, which works but has no preview. The 404 page also forwards
`…/s/sheet/` to `#v=sheet`, for a deploy that hasn't generated the page.

## The menu, and picking

Everything that isn't a photo lives behind one **☰** button (top-right; 44px, so it is easy to hit on a phone):

- **View:** Cloud or Contact sheet.
- **Picking** has no button and no mode: tap or click the **circle** on a photo (it appears once the photo has loaded), **hold a finger** on a photo, or **Shift-click** it with a mouse (⌘-click on a Mac and Ctrl-click
  elsewhere work too; a Ctrl-click on a Mac is a right-click, which is why Shift is the one to tell people). A picked photo has the accent border and a filled circle. A tap or
  click on the photo itself always opens it. The count rides on the share icon and the heart; a one-time hint tells a first-time visitor.
- **Music:** Play / Pause, Next track, what's playing, and a link to the full playlist (see below).
- **Picks:** once you have picks: View picks, Share picks, Download .zip, Clear (and Save to my picks on a shared link).

The button shows how many photos you have picked, and a ♪ while music plays. The menu closes when you pick a view or
start the music, on Escape, or when you tap anywhere outside it (that tap only closes the menu). It steps aside
while a photo is expanded (the music keeps playing). The layout fills exactly the visible screen on a phone and keeps
clear of the notch and home bar (`viewport-fit=cover` + `env(safe-area-inset-*)`; the demo page shows how).

## The expanded photo's buttons

An expanded photo has a bar of four standard icons (44px touch targets, so they fit even a 320px-wide iPhone):
**select** (the check button: picks the photo), **share** (copies a link), **download** (Drive
photos only) and **close**. They have no words on them; each has an accessible name and a tooltip. A long file name
shortens with "…" rather than pushing the icons off the screen.

## Soundtrack

```ts
createVadli(el, {
  apiKey, folders,
  soundtrack: './soundtrack.json',                  // or an array of tracks
  soundtrackLink: 'https://music.apple.com/us/playlist/<name>/pl.u-…', // optional
})
```

**Play music** in the menu starts the music with **one tap and nothing else on screen** (no embedded player to dismiss).
It moves through the tracks by itself, shuffled, skips any that fail to load, and shows what's playing in the menu
and on the phone's lock screen / headset controls (Media Session). A track is
`{ "title": "…", "artist": "…", "artwork": "https://…", "preview": "https://….m4a" }`; only https (or local) audio links
are accepted.

**Make the list from an Apple Music playlist:**

```bash
npm run build
node scripts/build-soundtrack.mjs --playlist https://music.apple.com/us/playlist/<name>/pl.u-… --out demo-dist/soundtrack.json
```

It reads the (public) playlist page for its songs and asks Apple's public iTunes Lookup service for each song's
**30-second preview**, so the soundtrack is those previews back to back, not whole songs. That is what Apple lets a web
page play without a login; whole songs need Apple Music (MusicKit with a developer token and each listener's sign-in),
so the menu offers **Open the full playlist in Apple Music** instead. The demo's deploy workflow runs this daily
(`VITE_SOUNDTRACK` repo variable = the playlist link); if it fails the menu simply has no Play music.

The visitor has to tap Play: browsers never let a page start sound by itself.

## Videos

A video is a tile with a ▶ badge that shows how long it is ("▶ 0:03", from Drive's own figure). Opening it plays it in a native
`<video>` streamed from the Drive API (`alt=media`), with the browser's controls. If that fails (a very large file, or a codec the
browser cannot decode, such as an iPhone's HEVC in Chrome on Windows), Vadli falls back to Drive's embedded player.

The `video` option says how it plays:

| `video.…` | default | |
|---|---|---|
| `autoplay` | `true` | Start as soon as it is opened (the visitor just clicked it; if a browser still refuses, it waits for the play button). |
| `loop` | `'short'` | `true` always, `false` never, `'short'` loops clips of 15 seconds or less: a photo-booth clip, a boomerang. |
| `muted` | `false` | Start muted. |

```ts
createVadli(el, { apiKey, folders: [videosFolderId], video: { loop: true, muted: true } })
```

A folder of videos reads "49 videos" (a mixed one "N items"). The picks `.zip` leaves videos out (too big to hold in memory) and says
so; the open video's Download button gets the file itself.

## Two Vadlis on one page

A photo album and a video album can share a page (a site with two sections or tabs). The keyboard (Esc, ←/→, Page Down, End...)
belongs to the instance the visitor last used (pointer, focus or wheel); one that is not showing, such as a hidden tab, never reacts;
before anyone has used either, the first one showing does. An instance can be hidden (`display:none`, a tab you are not on) and shown again: it keeps its layout. Set `syncUrl: false` on all but one: they would fight over the same `#m=`
hash. With a single instance nothing changes.

## Develop

This is the core package of the [Vadli monorepo](https://github.com/hetalhouse/vadli/); everything below runs from the repo root.

```bash
npm install              # all packages (npm workspaces)
cp .env.example .env     # VITE_DRIVE_API_KEY, VITE_DRIVE_FOLDERS
npm run dev              # the demo; with no key it shows generated sample tiles
npm test                 # this package's unit tests (Drive mapping, share links, sheet layout...)
npm run test:e2e         # Playwright: drift, expand, share, deep link, video, the editor, the header
npm run build            # this package -> packages/vadli/dist
npm run build:demo       # the demo -> demo-dist/
npm run build:all        # this package, then the React and Angular wrappers
```

`?videos` on the demo makes some sample tiles videos.

## Roadmap

- Private folders via Google sign-in (OAuth, `drive.file` / Picker)
- Vue wrapper component (React, Next.js and Angular wrappers are in `packages/`)
- Prev/next while expanded
- iOS app (Capacitor shell) once the web library is stable
