<p align="center"><img src="assets/icon.svg" alt="Vadli" width="128" height="128"></p>

# Vadli

Turn a Google Drive folder (or a Google Photos shared album) of photos and videos into a drifting, clickable, shareable
cloud: expand a photo in place, tick your favourites, share a link to one photo or to your picks, assemble a contact sheet,
and play the album's soundtrack. Framework-free at the core, with wrappers for React, Next.js and Angular.

**Live demo:** <https://hetalhouse.github.io/vadli/> · **Examples:** the [fiddles gallery](https://bradyhouse.github.io/fiddles/) (React, Next.js, Angular)

## Packages

| Package | Folder | What it is |
|---|---|---|
| [`@hetalhouse/vadli`](packages/vadli) | `packages/vadli` | The control: `createVadli(element, options)`. Framework-free TypeScript. **Start here** for the options, share links, picks, soundtrack... |
| [`@hetalhouse/vadli-react`](packages/vadli-react) | `packages/vadli-react` | React 18 / 19 `<Vadli>` component and `useVadli()` hook. Also what Next.js (App Router) uses. |
| [`@hetalhouse/vadli-angular`](packages/vadli-angular) | `packages/vadli-angular` | Angular 19+ standalone `<vadli>` component with signal inputs and outputs. |
| `@hetalhouse/vadli-vue3` | *(not yet)* | A Vue 3 wrapper is on the roadmap. |

Each package folder is named after its npm package and has its own README, `package.json` and tests. The wrappers
peer-depend on the core and add only the framework glue.

## The rest of the repo

| Folder | What it is |
|---|---|
| `demo/` | The live demo app (Vite): <https://hetalhouse.github.io/vadli/>. Imports the core from source. |
| `tests/e2e/` | Playwright browser tests against the demo (drift, expand, share, the editor, the header, destroy / re-create...). |
| `scripts/` | Build helpers: share-link pages (so a pasted link shows the photo), the Google Photos album fetch, the soundtrack, `check-package.mjs`. |
| `.github/workflows/` | `pages.yml` deploys the demo; `packages.yml` builds, type-checks and tests every package. |

## Develop

```bash
npm install              # every package (npm workspaces)
cp .env.example .env     # VITE_DRIVE_API_KEY, VITE_DRIVE_FOLDERS (optional: without them the demo uses sample tiles)
npm run dev              # the demo on :5173
npm run build:all        # the core, then the React and Angular wrappers
npm test                 # the core's unit tests          npm run test:packages   # the React wrapper's
npm run test:e2e         # the browser tests
npm run check:package    # every file each package.json points at exists (CI runs this)
```

### The demo's day tabs: Friday, Saturday, All

For **our own** Drive album (a key and `VITE_DRIVE_FOLDERS` set) the wedding weekend is **one album**, with the days as a **filter**: **Friday** (the welcome
party: the photo-booth clips), **Saturday** (the wedding: the photos and the ceremony film) and **All** (the whole weekend in one cloud). One viewer, one
set of picks, one share icon: a photo or clip picked on any day counts on every day, the Picks page shows them all, and the share icon sends them together.
Each day has its own heading (title, then the date) and its own playlist ("All" plays Saturday's); switching days keeps the view you are in (the contact
sheet stays the contact sheet), closes an open photo (and stops its video) and stops the other playlist. Every item carries its day (`VadliItem.group`),
so a link to a Friday clip opens on the Friday tab and a link to a Saturday photo on Saturday. `?tab=friday` (or `all`) opens straight on it (Saturday is the default).
The library side is `groups`, `group`, `setGroup()` and `setSoundtrack()` (see the options table).

Where things come from (`demo/site.ts`, `demo/folders.json`): Saturday's photos are `VITE_DRIVE_FOLDERS`, and its `folders` come with them (the *Ceremony* folder:
`Pics / 2026 / wedding / Video / Ceremony`: drop the film in and it joins the album on the next page load, ahead of the photos). Friday's folders are `days.friday.folders`
(`Video / H.264`: the web copies, which play in every browser; the HEVC originals one folder up stay as the archive), overridden by the
`VITE_FRIDAY_FOLDERS` repo variable or `?ff=<folder id>`. List the folder the files are *in*: the demo reads folders recursively. Playlists:
Saturday's is `VITE_SOUNDTRACK`, Friday's is in `demo/playlists.json` (`VITE_SOUNDTRACK_FRIDAY` overrides it); the deploy makes `soundtrack.json` and `soundtrack-friday.json`. `?albums` shows
the tabs with sample tiles (60 photos for Saturday, 24 clips for Friday; the e2e tests use it). Somebody else's shared folders (`?f=`) and the generated samples get no tabs.

## Guest uploads ("Add your photos & videos")

Guests who took photos or videos can add them from their phone, without an account. The album gets an **Add your photos & videos** item in the ☰ menu (and a link at the end of
the contact sheet); it opens `demo/upload.html`. The files go to a **private** Drive folder the album does not read (`Pics / 2026 / wedding / Guest uploads (Incoming, to review)`),
and the guest is told they will be added to the collection once Hetal and Brady have reviewed them. **You review, then move the good ones into `Photos / Guests`**: that folder is
inside the photos folder, so they show up in the album (on Saturday) the next time the page loads. Nothing from a guest is public until you move it.

How it works: the page asks a small Google Apps Script (`scripts/guest-upload.gs`, running as you) for an upload slot per file; the script makes a slot in the Incoming folder and
hands back Google's own upload address; the page then sends the file's bytes straight to Google, in 8 MB pieces (so a long video is fine, and the script only sees a tiny request
per file). Limits (in the script): photos and videos only, 2 GB a file, 600 slots a day.

**Set it up once** (signed in as the folder's owner):
1. The Incoming folder exists and is private (its id is `INCOMING_FOLDER_ID` at the top of the script). Do not share it.
2. <https://script.google.com> > **New project**. Paste `scripts/guest-upload.gs` into `Code.gs`. In **Project Settings** tick *Show "appsscript.json" manifest file* and paste
   `scripts/guest-upload.appsscript.json` into it (it asks for Drive and external-request access).
3. **Deploy > New deployment > Web app**: *Execute as* **Me**, *Who has access* **Anyone**. Authorise when asked: in Google's window click *Advanced > Go to ... (unsafe)* and **tick every
   permission box** (an unticked one makes uploads fail with "Something went wrong"; if that happens, pick `authorize` in the editor's function list, **Run** it and tick them all).
   Copy the address ending in `/exec`.
4. Open that address in a browser: it should answer `{"ok":true,"service":"guest-upload"}`.
5. In the GitHub repo: **Settings > Secrets and variables > Actions > Variables**, add `VITE_UPLOAD_URL` = that address, and re-run the deploy. (Until it is set there is no button.)
6. Try it from a phone: upload a photo; it appears in the Incoming folder within seconds. Move it to `Photos / Guests` to publish it.

`?upload=<address>` (on the album or on `upload.html`) overrides the address, which is how the tests run against a stand-in. Guests' iPhone originals (HEIC photos, HEVC videos) are kept as they
are: Drive shows HEIC photos, and HEVC videos play in Safari (Chrome falls back to Drive's own player).

## Releasing

Three npm packages go out together (`@hetalhouse/vadli`, then `-react` and `-angular`, which peer-depend on it). The
Angular package is published from its build output: `npm run build -w @hetalhouse/vadli-angular && npm publish ./packages/vadli-angular/dist`.
Before publishing anything: `npm run build:all && npm run check:package && npm test && npm run test:packages && npm run test:e2e`.

See [`CHANGELOG.md`](CHANGELOG.md). MIT licensed.
