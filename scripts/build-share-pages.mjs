#!/usr/bin/env node
// Generate one small HTML page per photo/video, so a pasted share link unfurls with the picture
// (iMessage, Slack, WhatsApp... don't run JavaScript or read #fragments). People who open a page are
// redirected straight into the app with that item open.
//
//   npm run build && npm run build:demo
//   node scripts/build-share-pages.mjs --out demo-dist --site https://you.github.io/vadli/ \
//        --folders <folderId>,<folderId> --key <driveApiKey>
//
// Each option also reads an env var: --out SHARE_OUT, --site SITE_URL, --folders VITE_DRIVE_FOLDERS,
// --key VITE_DRIVE_API_KEY, --title SHARE_TITLE, --description SHARE_DESCRIPTION, --referer SHARE_REFERER.
// The album's own preview (a link to the contact sheet, and to the site itself): --album-title VITE_TITLE and
// --image-id VITE_BACKGROUND (the Drive file id of the picture to show; default: the first photo).
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { buildSharePages, loadFolders, renderAlbumSharePage, thumbUrl } from '../packages/vadli/dist/vadli.js'

const arg = (name, env) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : process.env[env]
}

const out = arg('out', 'SHARE_OUT') ?? 'demo-dist'
const site = arg('site', 'SITE_URL')
const key = arg('key', 'VITE_DRIVE_API_KEY')
const folders = (arg('folders', 'VITE_DRIVE_FOLDERS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
// More folders to make pages for (each day's own: the ceremony film, the Friday clips) that links should NOT carry in their `?f=`: they open the
// album, and the site adds those itself. --extra-folders / EXTRA_FOLDERS.
const extraFolders = (arg('extra-folders', 'EXTRA_FOLDERS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)

// A Google Photos album written by scripts/fetch-album.mjs replaces Drive: --album-json / ALBUM_JSON.
const albumJson = arg('album-json', 'ALBUM_JSON')

if (!site || (!albumJson && (!key || !folders.length))) {
  console.error('Need --site and either --album-json, or --key and --folders (or SITE_URL, ALBUM_JSON, VITE_DRIVE_API_KEY, VITE_DRIVE_FOLDERS). See the header of this file.')
  process.exit(2)
}

// A Drive key restricted to HTTP referrers rejects requests that carry none, and Node sends none.
const referer = arg('referer', 'SHARE_REFERER') ?? site
const fetchWithReferer = (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, Referer: referer } })

const items = albumJson
  ? JSON.parse(await readFile(albumJson, 'utf8')).items
  : await loadFolders([...folders, ...extraFolders.filter((f) => !folders.includes(f))], { apiKey: key, recursive: true, fetch: fetchWithReferer })
const pages = buildSharePages(items, {
  site,
  folders,
  title: arg('title', 'SHARE_TITLE'),
  description: arg('description', 'SHARE_DESCRIPTION'),
})

for (const { path, html } of pages) {
  const file = join(out, path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, html)
}
console.log(`Wrote ${pages.length} share pages to ${join(out, 's')}/`)

// The album's own preview: a page for the contact sheet (`<site>s/sheet/`), and the same tags on the site's own page, so a
// link to either unfurls with a title, how many photos there are, and a picture.
const background = arg('image-id', 'VITE_BACKGROUND')
const albumTitle = arg('album-title', 'VITE_TITLE') || undefined
const shown = items.filter((i) => i.id !== background) // the background picture is not one of the album's photos
const image = background ? thumbUrl(background, 1200) : undefined
const nVideos = shown.filter((i) => i.kind === 'video').length
const plural = (k, one, many) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`
const counts = nVideos && nVideos < shown.length ? `${plural(shown.length - nVideos, 'photo', 'photos')} and ${plural(nVideos, 'video', 'videos')}` : nVideos ? plural(nVideos, 'video', 'videos') : plural(shown.length, 'photo', 'photos')
const albumHtml = renderAlbumSharePage(shown, { site, folders, albumTitle, image })
await mkdir(join(out, 's', 'sheet'), { recursive: true })
await writeFile(join(out, 's', 'sheet', 'index.html'), albumHtml)

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pick = (name) => albumHtml.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)">`))?.[1] ?? ''
try {
  const indexPath = join(out, 'index.html')
  const html = await readFile(indexPath, 'utf8')
  if (!html.includes('og:title')) {
    const tags = [
      ['meta', 'property="og:type" content="website"'],
      ['meta', `property="og:title" content="${pick('og:title')}"`],
      ['meta', `property="og:description" content="${esc(`${counts}. Tap one to open it.`)}"`],
      ['meta', `property="og:url" content="${esc(site)}"`],
      ['meta', `property="og:image" content="${pick('og:image')}"`],
      ['meta', 'name="twitter:card" content="summary_large_image"'],
      ['meta', `name="twitter:title" content="${pick('og:title')}"`],
      ['meta', `name="twitter:image" content="${pick('og:image')}"`],
    ].map(([t, a]) => `<${t} ${a}>`).join('\n  ')
    await writeFile(indexPath, html.replace('</head>', `  ${tags}\n</head>`))
    console.log('Added link-preview tags to index.html')
  }
} catch (e) {
  console.warn(`Could not add link-preview tags to index.html: ${e.message}`)
}
console.log(`Wrote ${join(out, 's', 'sheet', 'index.html')}`)
