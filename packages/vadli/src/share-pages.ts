import type { VadliItem } from './types'
import { buildShare, buildSharePage, buildViewSharePage, isDriveId } from './share'
import { thumbUrl } from './drive'

export interface SharePageOptions {
  /** Absolute URL of the deployed app, e.g. https://you.github.io/vadli/ */
  site: string
  /** Drive folder ids the app should open (carried in the redirect). */
  folders: string[]
  /** Preview title. Default "A photo shared with you". File names are not used: they are rarely meant for sharing. */
  title?: string
  description?: string
  siteName?: string
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** JSON that is safe inside an inline <script>. */
const js = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c')

/**
 * The page a shared link points at. Crawlers read its Open Graph / Twitter tags (so the link unfurls with
 * the photo); people are redirected straight into the app with that photo open.
 */
export function renderSharePage(item: VadliItem, o: SharePageOptions): string {
  const site = new URL(o.site).toString()
  const video = item.kind === 'video'
  const title = o.title ?? (video ? 'A video shared with you' : 'A photo shared with you')
  const description = o.description ?? (video ? 'Open it in Vadli to watch it.' : 'Open it in Vadli, a drifting cloud of photos.')
  const siteName = o.siteName ?? 'Vadli'
  const app = buildShare(site, { folders: o.folders, file: item.id })
  const page = buildSharePage(site, { file: item.id, folders: o.folders })
  // The item's own resize URL (Drive and Google Photos albums both end in `=w<px>`), else Drive's by id.
  const image = /=w\d+$/.test(item.full) ? item.full.replace(/=w\d+$/, '=w1200') : thumbUrl(item.id, 1200)
  const h = Math.max(1, Math.round((1200 * item.height) / item.width))
  const alt = item.kind === 'video' ? 'A video shared from Vadli' : 'A photo shared from Vadli'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(siteName)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0b0d12">
<link rel="canonical" href="${esc(page)}">
<link rel="icon" type="image/svg+xml" href="${esc(site)}favicon.svg">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(page)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="${h}">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0; url=${esc(app)}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e8ecf4;font:16px system-ui,sans-serif}a{color:#7aa2ff}</style>
</head>
<body>
<p>Opening in ${esc(siteName)}… <a href="${esc(app)}">Open it now</a></p>
<script>location.replace(${js(app)})</script>
</body>
</html>
`
}

export interface AlbumSharePageOptions extends SharePageOptions {
  /** The album's name, for the preview title. Default "A photo album". */
  albumTitle?: string
  /** Preview description. Default "<n> photos: the contact sheet. Tap one to open it." */
  albumDescription?: string
  /** The preview picture: a URL. Default: the first photo. */
  image?: string
}

/**
 * The page a link to the album's contact sheet points at: its Open Graph tags give the link a preview (title, how many photos,
 * a picture), and people who open it go straight into the app in the contact sheet.
 */
export function renderAlbumSharePage(items: VadliItem[], o: AlbumSharePageOptions): string {
  const site = new URL(o.site).toString()
  const title = o.albumTitle ?? 'A photo album'
  const n = items.length
  const videos = items.filter((i) => i.kind === 'video').length
  const count = (k: number, one: string, many: string) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`
  const counts = videos && videos < n ? `${count(n - videos, 'photo', 'photos')} and ${count(videos, 'video', 'videos')}` : videos ? count(n, 'video', 'videos') : count(n, 'photo', 'photos')
  const description = o.albumDescription ?? `${counts}: the contact sheet. Tap one to open it.`
  const siteName = o.siteName ?? 'Vadli'
  const app = buildShare(site, { folders: o.folders, view: 'sheet' })
  const page = buildViewSharePage(site, { folders: o.folders, view: 'sheet' })
  const first = items[0]
  const image = o.image ?? (first ? (/=w\d+$/.test(first.full) ? first.full.replace(/=w\d+$/, '=w1200') : thumbUrl(first.id, 1200)) : `${site}apple-touch-icon.png`)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(siteName)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0b0d12">
<link rel="canonical" href="${esc(page)}">
<link rel="icon" type="image/svg+xml" href="${esc(site)}favicon.svg">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(page)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:alt" content="A photo from ${esc(title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0; url=${esc(app)}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e8ecf4;font:16px system-ui,sans-serif}a{color:#7aa2ff}</style>
</head>
<body>
<p>Opening ${esc(title)}… <a href="${esc(app)}">Open it now</a></p>
<script>location.replace(${js(app)})</script>
</body>
</html>
`
}

/** Every share page for a set of items: `[path under the site root, html]`. */
export function buildSharePages(items: VadliItem[], o: SharePageOptions): { path: string; html: string }[] {
  return items.filter((i) => isDriveId(i.id)).map((i) => ({ path: `s/${i.id}/index.html`, html: renderSharePage(i, o) }))
}
