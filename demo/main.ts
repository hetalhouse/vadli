import { buildSharePage, buildViewSharePage, createVadli, isDriveId, parseShare, sampleItems, type Vadli, type VadliItem } from '../packages/vadli/src'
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
// `?editor=0` = the plain grid everywhere; `?editor=all` = the editor in the full contact sheet too (the e2e tests use it)
const editorOption = new URLSearchParams(location.search).get('editor') === '0' ? { editor: false } : new URLSearchParams(location.search).get('editor') === 'all' ? { editor: 'all' as const } : {}
const videoOptions = {
  ...(new URLSearchParams(location.search).get('vautoplay') === '0' ? { autoplay: false } : {}),
  ...(['1', '0'].includes(new URLSearchParams(location.search).get('vloop') ?? '') ? { loop: new URLSearchParams(location.search).get('vloop') === '1' } : {}),
  ...(new URLSearchParams(location.search).get('vmuted') === '1' ? { muted: true } : {}),
}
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

// ---- the albums: always the photos; for our own album also the photo booth videos, as a second Vadli behind a Videos tab.
// The tab bar shows only for our own Drive album with a videos folder (not for the generated samples, not for somebody else's
// shared folders), or with `?albums` (the e2e tests, and a look at it locally).
// (an unset repo variable arrives as '', which is "not set": hence ||, not ??)
const videoFolders = (new URLSearchParams(location.search).get('vf') ?? ((import.meta.env.VITE_VIDEO_FOLDERS as string | undefined) || site.videos?.folders.join(',') || ''))
  .split(',')
  .map((x) => x.trim())
  .filter(isDriveId)
const withAlbums = new URLSearchParams(location.search).has('albums') || (ours && !!key && videoFolders.length > 0)
type AlbumTab = 'photos' | 'videos'
const landing: AlbumTab = withAlbums && new URLSearchParams(location.search).get('tab') === 'videos' ? 'videos' : 'photos'

/** The photos: the whole demo as it always was (shared folders, share pages, the soundtrack, the editor...). */
function makePhotos(view?: 'cloud' | 'sheet'): Vadli {
  // With the Photos / Videos bar showing, the bar carries the name: this album's heading says what it is (`?title=` still wins)
  const heading = titleParam ?? (withAlbums ? (site.photosTitle ?? 'Photos') : title)
  const instance = createVadli(document.getElementById('app')!, {
    background,
    ...(view ? { view } : {}), // carried over from the other tab
    ...(heading ? { title: heading } : {}),
    ...(subtitle ? { header: { title: heading, subtitle } } : {}),
    ...(ours && site.footer ? { footer: site.footer } : {}),
    // `?editor=0` = the plain grid everywhere; `?editor=all` = the editor in the full contact sheet too (the e2e tests use it)
    ...editorOption,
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
    video: videoOptions,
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
  if (!title && titleParam === null && !withAlbums && !albumItems && key && !shared.length && folders.length === 1) {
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

  return instance
}

/** The videos: a second Vadli. syncUrl is off (two instances would fight over the same #m= hash; here the URL says which tab). */
function makeVideos(view?: 'cloud' | 'sheet'): Vadli {
  const head = site.videos ?? { title: 'Videos', subtitle: '' }
  const v = createVadli(document.getElementById('app-videos')!, {
    background,
    ...(view ? { view } : {}), // carried over from the other tab
    title: head.title,
    ...(head.subtitle ? { header: { title: head.title, subtitle: head.subtitle } } : {}),
    ...(ours && site.footer ? { footer: site.footer } : {}),
    syncUrl: false,
    video: videoOptions,
    onError: (e) => console.warn('[vadli]', e.message),
    ...(speedParam !== null && speedParam !== '' && !Number.isNaN(Number(speedParam)) ? { speed: Number(speedParam) } : {}),
    ...(new URLSearchParams(location.search).get('handle') === '0' ? { handle: false } : {}),
    ...(new URLSearchParams(location.search).get('tabs') === '0' ? { tabs: false } : {}),
    ...editorOption, // the picks editor too: moving, resizing and restoring work for videos as for photos
    ...(key && videoFolders.length && !new URLSearchParams(location.search).has('albums') ? { apiKey: key, folders: videoFolders, recursive: true } : { items: sampleVideos(24) }),
  })
  ;(window as unknown as { vadliVideos: unknown }).vadliVideos = v
  return v
}

/** A fake video album for `?albums`: the sample tiles as 3-second clips. */
function sampleVideos(n: number): VadliItem[] {
  return sampleItems(n).map((it, i) => ({ ...it, id: `v${it.id}`, kind: 'video' as const, video: './no-such-clip.mp4', embed: 'about:blank', duration: 3 + (i % 3) }))
}

const made: Partial<Record<AlbumTab, Vadli>> = {}
let photosDocTitle = ''
function show(tab: AlbumTab) {
  document.getElementById('app')!.hidden = tab !== 'photos'
  document.getElementById('app-videos')!.hidden = tab !== 'videos'
  for (const t of ['photos', 'videos'] as const) {
    const b = document.getElementById(`albumtab-${t}`)
    b?.setAttribute('aria-selected', String(t === tab))
  }
  // The way you are looking (the drifting cloud, or the contact sheet) goes with you: switching from the photos in the contact sheet
  // to the videos shows the videos in the contact sheet too, not back in the cloud.
  const leaving = (['photos', 'videos'] as const).find((t) => t !== tab && made[t])
  const view = leaving ? made[leaving]!.view : undefined
  // each one is made the first time it is shown: a hidden box has no size to lay out in
  if (!made[tab]) {
    made[tab] = tab === 'photos' ? makePhotos(view) : makeVideos(view)
    if (tab === 'photos') photosDocTitle = document.title // what makePhotos() set it to
  } else if (view && made[tab]!.view !== view) {
    made[tab]!.setView(view)
  }
  // the browser tab says where you are
  if (tab === 'videos') document.title = [site.videos?.title, site.mark].filter(Boolean).join(' \u00b7 ') || 'Videos'
  else if (photosDocTitle) document.title = photosDocTitle
}

if (!withAlbums) {
  made.photos = makePhotos() // as it always was: one Vadli, made at once
} else {
  document.body.classList.add('has-albums')
  if (site.mark) document.getElementById('albummark')!.textContent = site.mark
  document.getElementById('albumbar')!.hidden = false
  for (const b of document.querySelectorAll<HTMLButtonElement>('.albumtab')) {
    b.addEventListener('click', () => {
      const tab = b.dataset.tab as AlbumTab
      const u = new URL(location.href)
      if (tab === 'videos') u.searchParams.set('tab', 'videos')
      else u.searchParams.delete('tab')
      history.replaceState(null, '', u.pathname + u.search + u.hash)
      show(tab)
    })
  }
  show(landing)
}
