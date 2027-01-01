import { buildSharePage, buildViewSharePage, createVadli, isDriveId, parseShare, sampleItems, type Vadli, type VadliItem } from '../packages/vadli/src'
import { site } from './site'
import playlists from './playlists.json'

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
// The picks page is a plain grid here: moving and resizing photos on it is not needed. `?editor=picks` brings the editor back (the library's default), `?editor=all`
// puts it on the contact sheet too.
const editorParam = new URLSearchParams(location.search).get('editor')
const editorOption = editorParam === 'all' ? { editor: 'all' as const } : editorParam === 'picks' ? {} : { editor: false }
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
// A link whose folders are our own album's (every link our share pages make: `?f=<the photos folder>#m=<id>`) is still our album: the whole site,
// with its header, the day tabs and the occasion's details. Only a link to somebody else's folders is shown plain.
const sharedIsOurs = shared.length > 0 && shared.every((f) => defaults.includes(f))
const ours = !!(albumItems || (key && folders.length)) && (!shared.length || sharedIsOurs)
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
const uploadParam = new URLSearchParams(location.search).get('upload')
const uploadEndpoint = uploadParam || (import.meta.env.VITE_UPLOAD_URL as string | undefined) || ''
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

// ---- the days: Saturday is the whole demo as it always was; for our own album Friday is a second Vadli behind a tab.
// The tab bar shows only for our own Drive album with a Friday folder (not for the generated samples, not for somebody else's shared
// folders), or with `?albums` (the e2e tests, and a look at it locally).
// (an unset repo variable arrives as '', which is "not set": hence ||, not ??)
const idList = (s: string) => s.split(',').map((x) => x.trim()).filter(isDriveId)
const fridayFolders = idList(new URLSearchParams(location.search).get('ff') ?? ((import.meta.env.VITE_FRIDAY_FOLDERS as string | undefined) || site.days.friday.folders.join(',')))
const withAlbums = new URLSearchParams(location.search).has('albums') || (ours && !!key && fridayFolders.length > 0)
// Friday's own playlist (Saturday's is VITE_SOUNDTRACK): the deploy turns it into soundtrack-friday.json, like soundtrack.json. The link is in
// demo/playlists.json (the deploy reads the same file); VITE_SOUNDTRACK_FRIDAY, if set, wins. Only our own album gets it.
const fridayLink = new URLSearchParams(location.search).get('fridaylink') || (import.meta.env.VITE_SOUNDTRACK_FRIDAY as string | undefined) || (ours ? playlists.friday : undefined) || undefined
const fridaySoundtrack = new URLSearchParams(location.search).get('fridaysoundtrack') || (fridayLink ? new URL('soundtrack-friday.json', document.baseURI).href : undefined)
// An expanded photo or video does not show its file name (IMG_4821.jpg, welcome-party-booth-08.mp4: nobody needs it) on our own album; the plain
// sample demo keeps it, and `?hidenames` turns it off anywhere.
const showName = !(ours || withAlbums || new URLSearchParams(location.search).has('hidenames'))
type AlbumTab = 'friday' | 'saturday' | 'all'
// ?tab=friday (or the old ?tab=videos) lands on Friday, ?tab=all on everything; the rest on Saturday
const tabParam = new URLSearchParams(location.search).get('tab') ?? ''
const landing: AlbumTab = !withAlbums ? 'saturday' : ['friday', 'videos'].includes(tabParam) ? 'friday' : tabParam === 'all' ? 'all' : 'saturday'
const dayOf = (t: AlbumTab) => (t === 'all' ? site.all : site.days[t])
const groupOf = (t: AlbumTab) => (t === 'all' ? null : t)
const soundtrackFor = (t: AlbumTab) => (t === 'friday' ? { soundtrack: fridaySoundtrack, soundtrackLink: fridayLink } : { soundtrack, soundtrackLink })

/** A fake video album for `?albums`: the sample tiles as 3-second clips. */
function sampleVideos(n: number): VadliItem[] {
  return sampleItems(n).map((it, i) => ({ ...it, id: `v${it.id}`, kind: 'video' as const, video: './no-such-clip.mp4', embed: 'about:blank', duration: 3 + (i % 3) }))
}

/**
 * What the album is made of. With the day tabs it is ONE album (one cloud, one set of picks, one share icon, links that open any item): every item
 * carries its day, and the tabs only filter. Saturday's group is the day's own folders (the ceremony film: FIRST, so it leads the contact sheet instead of
 * being the last of hundreds of tiles) and then the photos folders.
 */
function source() {
  if (feedParam) return { feed: feedParam }
  if (albumItems) return { items: albumItems }
  if (key && folders.length) {
    if (!withAlbums) return { apiKey: key, folders, recursive: true }
    return { apiKey: key, recursive: true, groups: { saturday: [...site.days.saturday.folders.filter((f) => !folders.includes(f)), ...folders], friday: fridayFolders } }
  }
  if (withAlbums) return { items: [...sample(60).map((i) => ({ ...i, group: 'saturday' })), ...sampleVideos(24).map((i) => ({ ...i, group: 'friday' }))] }
  return { items: sample(60) }
}

let viewer: Vadli | undefined
let current: AlbumTab = landing
let saturdayDocTitle = ''

function makeAlbum(): Vadli {
  // With the days bar showing, the bar carries the name: this album's heading says which day it is (`?title=` still wins)
  const day = dayOf(landing)
  const heading = titleParam ?? (withAlbums ? day.title : title)
  const sub = new URLSearchParams(location.search).get('subtitle') ?? (withAlbums ? day.subtitle : subtitle)
  const instance = createVadli(document.getElementById('app')!, {
    background,
    ...(heading ? { title: heading } : {}),
    ...(sub ? { header: { title: heading, subtitle: sub } } : {}),
    ...(ours && site.footer ? { footer: site.footer } : {}),
    // `?editor=0` = the plain grid everywhere; `?editor=all` = the editor in the full contact sheet too (the e2e tests use it)
    ...editorOption,
    ...(Number(new URLSearchParams(location.search).get('maxloaded')) ? { sheetMaxLoaded: Number(new URLSearchParams(location.search).get('maxloaded')) } : {}),
    ...(withAlbums ? soundtrackFor(landing) : { ...(soundtrack ? { soundtrack } : {}), ...(soundtrackLink ? { soundtrackLink } : {}) }),
    // Visitors' saved picks stay filed under the photos folder alone (what it was before the ceremony folder and the Friday clips joined the album),
    // so nobody who had already picked photos loses them
    ...(withAlbums && key && folders.length && !feedParam && !albumItems ? { storageKey: [...folders].sort().join(',') } : {}),
    onError: (e) => console.warn('[vadli]', e.message),
    ...(sharePages
      ? {
          shareLink: (item: VadliItem) => buildSharePage(location.origin + location.pathname.replace(/[^/]*$/, ''), { file: item.id, folders }),
          // "Share this view": the contact sheet gets its own share page, so the link unfurls with a picture (Friday's and the whole weekend's open on that tab)
          shareViewLink: (v: 'cloud' | 'sheet') => {
            const base = location.origin + location.pathname.replace(/[^/]*$/, '')
            if (current === 'saturday') return buildViewSharePage(base, { folders, view: v === 'sheet' ? ('sheet' as const) : undefined })
            return `${base}?tab=${current}${v === 'sheet' ? '#v=sheet' : ''}`
          },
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
    onImmersive: (on) => document.body.classList.toggle('immersive', on),
    // "Add your photos & videos": only when the upload service is set up (VITE_UPLOAD_URL at deploy; `?upload=<url>` for the e2e tests)
    ...(uploadEndpoint ? { contribute: { label: 'Add your photos & videos', href: `./upload.html${uploadParam ? `?upload=${encodeURIComponent(uploadParam)}` : ''}` } } : {}),
    showName,
    ...(new URLSearchParams(location.search).get('tabs') === '0' ? { tabs: false } : {}),
    ...(new URLSearchParams(location.search).get('brand') === '0' ? { brand: false } : {}), // `?brand=0` removes the "Made with Vadli" line
    ...source(),
    ...(withAlbums && groupOf(landing) ? { group: groupOf(landing)! } : {}),
    // A link to a photo or video opens on ITS day (a Friday clip on the Friday tab), unless you are on All.
    onReady: (its) => {
      if (!withAlbums || !viewer) return
      const id = parseShare(location).file
      const g = id ? its.find((i) => i.id === id)?.group : undefined
      if ((g === 'friday' || g === 'saturday') && current !== 'all' && current !== g) {
        show(g)
        setTabParam(g)
      }
    },
  })
  viewer = instance
  ;(window as unknown as { vadli: unknown }).vadli = instance

  // The browser tab says the same thing as the heading.
  const tabTitle = (t: string) => {
    if (t) document.title = t
  }
  tabTitle(withAlbums ? (landing === 'saturday' ? title : [day.title, site.mark].filter(Boolean).join(' · ')) : title)
  saturdayDocTitle = withAlbums && landing !== 'saturday' ? title : document.title
  // No title given: a single Drive folder of our own is named after its folder, like an album.
  if (!title && titleParam === null && !withAlbums && !albumItems && key && (!shared.length || sharedIsOurs) && folders.length === 1) {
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

function setTabParam(tab: AlbumTab) {
  const u = new URL(location.href)
  if (tab === 'saturday') u.searchParams.delete('tab')
  else u.searchParams.set('tab', tab)
  history.replaceState(null, '', u.pathname + u.search + u.hash)
}

/** A tab: the same album, filtered to that day (or all of it), with that day's heading and playlist. */
function show(tab: AlbumTab) {
  current = tab
  for (const t of ['friday', 'saturday', 'all'] as const) document.getElementById(`albumtab-${t}`)?.setAttribute('aria-selected', String(t === tab))
  if (!viewer) return
  const day = dayOf(tab)
  viewer.setGroup(groupOf(tab)) // (closes an open photo, and so stops a video; the view you are in, cloud or sheet, stays)
  viewer.setHeader({ title: titleParam ?? day.title, subtitle: day.subtitle })
  const music = soundtrackFor(tab)
  void viewer.setSoundtrack(music.soundtrack, music.soundtrackLink) // each day has its own playlist; "All" plays Saturday's; the same playlist again is left playing
  // the browser tab says where you are
  if (tab === 'saturday') {
    if (saturdayDocTitle) document.title = saturdayDocTitle
  } else document.title = [day.title, site.mark].filter(Boolean).join(' · ')
}

if (!withAlbums) {
  makeAlbum() // as it always was
} else {
  document.body.classList.add('has-albums')
  if (site.mark) document.getElementById('albummark')!.textContent = site.mark
  document.getElementById('albumbar')!.hidden = false
  makeAlbum()
  for (const b of document.querySelectorAll<HTMLButtonElement>('.albumtab')) {
    b.addEventListener('click', () => {
      const tab = b.dataset.tab as AlbumTab
      setTabParam(tab)
      show(tab)
    })
  }
  show(landing)
}
