import { buildSharePage, buildViewSharePage, createVadli, parseShare, sampleItems, type VadliItem } from '../packages/vadli/src'
import { site } from './site'

const key = import.meta.env.VITE_DRIVE_API_KEY as string | undefined
const defaults = ((import.meta.env.VITE_DRIVE_FOLDERS as string | undefined) ?? '').split(',').filter(Boolean)
const shared = parseShare(location).folders
const folders = shared.length ? shared : defaults
// Background image: `?bg=<driveFileId or url>`, else the build-time default (VITE_BACKGROUND).
const background = new URLSearchParams(location.search).get('bg') || (import.meta.env.VITE_BACKGROUND as string | undefined) || undefined

// A Google Photos album instead of Drive: the deploy runs scripts/fetch-album.mjs (ALBUM_URL), which writes album.json
// beside the page, and sets VITE_ALBUM=1. `?album` turns it on locally. Off (the default), nothing is fetched and the
// instance starts synchronously. On, but no file (a 404, or the dev server's html fallback) = Drive folders, else samples.
const useAlbum = import.meta.env.VITE_ALBUM === '1' || location.search.includes('album')
const album = useAlbum
  ? await fetch(new URL('album.json', document.baseURI))
      .then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? (r.json() as Promise<{ title?: string; items?: VadliItem[] }>) : null))
      .catch(() => null)
  : null
const albumItems = album?.items?.length ? album.items : undefined

// The page title (an album heading): `?title=` (also what the e2e tests use), else VITE_TITLE, else the Photos album's own
// title, else, for a single Drive folder, that folder's name (looked up below). A shared link to somebody else's folders
// gets no title: it isn't ours to name.
const titleParam = new URLSearchParams(location.search).get('title')
const title = titleParam ?? (import.meta.env.VITE_TITLE as string | undefined) ?? (albumItems ? (album?.title ?? '') : '')

// The occasion's details (demo/site.ts) go with OUR album only: not the generated samples, not a link to someone else's folders.
const ours = !!(albumItems || (key && folders.length)) && !shared.length
const subtitle = new URLSearchParams(location.search).get('subtitle') ?? (ours ? site.subtitle : undefined)

/** No Drive key/folders configured: generated tiles so the cloud still runs. */
const flaky = location.search.includes('flaky')
// The soundtrack: VITE_SOUNDTRACK = a public Apple Music playlist link. The deploy turns it into soundtrack.json (30-second
// previews, via scripts/build-soundtrack.mjs); the menu's "Play music" plays that and links to the full playlist.
// `?soundtrack=<url of a tracks json>` and `?soundtracklink=<link>` override them (the e2e tests use these).
const soundtrackLink = new URLSearchParams(location.search).get('soundtracklink') || (import.meta.env.VITE_SOUNDTRACK as string | undefined) || undefined
const soundtrackParam = new URLSearchParams(location.search).get('soundtrack')
const soundtrack = soundtrackParam || (soundtrackLink ? new URL('soundtrack.json', document.baseURI).href : undefined)
// Deployed builds link to a generated share page per photo, so pasted links show the picture.
// `?sharepages` turns that on locally (the e2e tests use it).
const sharePages = import.meta.env.VITE_SHARE_PAGES === '1' || location.search.includes('sharepages')
const speedParam = new URLSearchParams(location.search).get('speed')
// `?feed=<url of a JSON photo feed>` loads the photos from that JSON (Media RSS as JSON, or a plain list) instead of Drive / samples.
const feedParam = new URLSearchParams(location.search).get('feed')

function sample(n: number): VadliItem[] {
  return sampleItems(n).map((item, i) => ({
    ...item,
    // `?flaky` points thumbnails at a URL the e2e tests answer with 429s, to exercise the retry/back-off path.
    ...(flaky ? { thumb: `${location.origin}/__thumb/${i}.svg` } : {}),
    // `?videos` makes every 5th sample a video (the source 404s on purpose: it exercises the player + fallback).
    ...(location.search.includes('videos') && i % 5 === 0 ? { kind: 'video' as const, video: './missing.mp4', embed: 'about:blank', duration: 3 + (i % 7) * 12 } : {}),
  }))
}

// `window.vadli` is for the tests and for poking at it in the console. `?editor=0` shows the plain still grid instead of the fabric editor.
const instance = createVadli(document.getElementById('app')!, {
  background,
  ...(title ? { title } : {}),
  ...(subtitle ? { header: { title, subtitle } } : {}),
  ...(ours && site.footer ? { footer: site.footer } : {}),
  // `?editor=0` = the plain grid everywhere; `?editor=all` = the editor in the full contact sheet too (the e2e tests use it)
  ...(new URLSearchParams(location.search).get('editor') === '0' ? { editor: false } : new URLSearchParams(location.search).get('editor') === 'all' ? { editor: 'all' as const } : {}),
  ...(Number(new URLSearchParams(location.search).get('maxloaded')) ? { sheetMaxLoaded: Number(new URLSearchParams(location.search).get('maxloaded')) } : {}),
  ...(soundtrack ? { soundtrack } : {}),
  ...(soundtrackLink ? { soundtrackLink } : {}),
  onError: (e) => console.warn('[vadli]', e.message),
  ...(sharePages
    ? {
        shareLink: (item: VadliItem) => buildSharePage(location.origin + location.pathname.replace(/[^/]*$/, ''), { file: item.id, folders }),
        // "Share this view": the contact sheet gets its own share page, so the link unfurls with a picture
        shareViewLink: (v: 'cloud' | 'sheet') => buildViewSharePage(location.origin + location.pathname.replace(/[^/]*$/, ''), { folders, view: v === 'sheet' ? ('sheet' as const) : undefined }),
      }
    : {}),
  ...(flaky ? { imageRetryDelay: 60 } : {}),
  // `?speed=N` speeds up the drift (the e2e tests use it to force tiles to recycle quickly).
  ...(speedParam !== null && speedParam !== '' && !Number.isNaN(Number(speedParam)) ? { speed: Number(speedParam) } : {}),
  // `?handle=0` turns the touch explore helpers off (most of the e2e tests use it; the ones for the helpers don't)
  ...(new URLSearchParams(location.search).get('handle') === '0' ? { handle: false } : {}),
  // `?tabs=0` keeps the quick actions at the top right on a phone (most of the e2e tests use it; the ones for the bottom bar don't)
  // `?vautoplay=0`, `?vloop=1|0` (default: short clips loop), `?vmuted=1`: the video options (the e2e tests use them)
  video: {
    ...(new URLSearchParams(location.search).get('vautoplay') === '0' ? { autoplay: false } : {}),
    ...(['1', '0'].includes(new URLSearchParams(location.search).get('vloop') ?? '') ? { loop: new URLSearchParams(location.search).get('vloop') === '1' } : {}),
    ...(new URLSearchParams(location.search).get('vmuted') === '1' ? { muted: true } : {}),
  },
  ...(new URLSearchParams(location.search).get('tabs') === '0' ? { tabs: false } : {}),
  ...(new URLSearchParams(location.search).get('brand') === '0' ? { brand: false } : {}), // `?brand=0` removes the "Made with Vadli" line
  ...(feedParam ? { feed: feedParam } : albumItems ? { items: albumItems } : key && folders.length ? { apiKey: key, folders, recursive: true } : { items: sample(60) }),
})
;(window as unknown as { vadli: unknown }).vadli = instance

// The browser tab says the same thing as the heading.
const tabTitle = (t: string) => {
  if (t) document.title = t
}
tabTitle(title)
// No title given: a single Drive folder of our own is named after its folder, like an album.
if (!title && titleParam === null && !albumItems && key && !shared.length && folders.length === 1) {
  fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folders[0])}?fields=name&key=${encodeURIComponent(key)}`)
    .then((r) => (r.ok ? (r.json() as Promise<{ name?: string }>) : null))
    .then((f) => {
      if (f?.name) {
        instance.setTitle(f.name)
        tabTitle(f.name)
      }
    })
    .catch(() => undefined) // no title is fine
}
