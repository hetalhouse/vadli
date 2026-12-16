import type { VadliItem } from './types'

/**
 * Google Photos shared albums as a photo source (unofficial).
 *
 * Google closed the Photos Library API to this in 2025, so there is no supported way to read a shared album. What
 * does work is what the share page itself does: the first 300 photos are embedded in the page, and the rest are
 * fetched with one internal `batchexecute` call per page. This reads the same data. It is best effort: if Google
 * changes the page, `fetchAlbum` throws a clear error. Run it at build time (Node) rather than in the browser,
 * where cross-origin rules block it; see `scripts/fetch-album.mjs`.
 */

const PHOTOS_HOST = 'https://photos.google.com'
const RPC = 'snAcKc'
const IMAGE_HOST = 'https://lh3.googleusercontent.com/'
const MAX_PAGES = 100

// Google serves a redirect to a plain UA, but an interstitial to a browser-like one; the share page wants the opposite.
const REDIRECT_UA = 'Mozilla/5.0'
const PAGE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'

/** One entry of the album's media list: `[mediaKey, [url, width, height, ...], uploadedAtMs, ...]`. */
type RawItem = [string, [string, number, number, ...unknown[]], ...unknown[]]

export interface AlbumOptions {
  fetch?: typeof fetch
}

export interface Album {
  title: string
  items: VadliItem[]
}

/** `{ id, key }` from a long share link (`photos.google.com/share/<id>?key=<key>`), or null. */
export function parseAlbumUrl(link: string): { id: string; key: string } | null {
  let u: URL
  try {
    u = new URL(link)
  } catch {
    return null
  }
  if (u.hostname !== 'photos.google.com') return null
  const m = /^\/share\/([A-Za-z0-9_-]{10,})\/?$/.exec(u.pathname)
  const key = u.searchParams.get('key')
  return m && key ? { id: m[1], key } : null
}

const isRaw = (r: unknown): r is RawItem =>
  Array.isArray(r) &&
  typeof r[0] === 'string' &&
  Array.isArray(r[1]) &&
  typeof r[1][0] === 'string' &&
  r[1][0].startsWith(IMAGE_HOST) &&
  Number(r[1][1]) > 0 &&
  Number(r[1][2]) > 0

/** Map one raw album entry to a cloud item. Photos only: a video would show as its still frame. */
export function toAlbumItem(raw: RawItem, index: number): VadliItem {
  const base = raw[1][0].replace(/=[^/]*$/, '')
  return {
    id: raw[0],
    kind: 'image',
    name: `photo-${String(index + 1).padStart(3, '0')}.jpg`,
    width: raw[1][1],
    height: raw[1][2],
    thumb: `${base}=w400`,
    full: `${base}=w1600`,
    original: `${base}=d`,
    download: `${base}=d`,
    // These image URLs show in <img> but send no CORS headers, so a script can't fetch them (no zip).
    corsFetch: false,
  }
}

interface AlbumPage {
  title?: string
  raw: RawItem[]
  token?: string
}

/** The share page: its album title, the first page of photos and the token for the next. */
export function parseAlbumPage(html: string): AlbumPage | null {
  const blocks = html.matchAll(/AF_initDataCallback\(\{key: 'ds:\d+'[\s\S]*?data:([\s\S]*?), sideChannel: \{\}\}\);<\/script>/g)
  for (const [, json] of blocks) {
    let data: any
    try {
      data = JSON.parse(json)
    } catch {
      continue
    }
    if (Array.isArray(data?.[1]) && data[1].some(isRaw)) {
      return {
        title: typeof data[3]?.[1] === 'string' ? data[3][1] : undefined,
        raw: data[1].filter(isRaw),
        token: typeof data[2] === 'string' && data[2] ? data[2] : undefined,
      }
    }
  }
  return null
}

/** A `batchexecute` response: the next page of photos and the token after it. */
export function parseBatchResponse(text: string): AlbumPage | null {
  let rows: any
  try {
    rows = JSON.parse(text.replace(/^\)\]\}'/, ''))
  } catch {
    return null
  }
  const payload = Array.isArray(rows) ? rows.find((r: any) => r?.[1] === RPC)?.[2] : undefined
  if (typeof payload !== 'string') return null
  try {
    const data = JSON.parse(payload)
    return { raw: (data?.[1] ?? []).filter(isRaw), token: typeof data?.[2] === 'string' && data[2] ? data[2] : undefined }
  } catch {
    return null
  }
}

/** Follow a `photos.app.goo.gl` short link to the long share link. */
async function resolveShortLink(link: string, doFetch: typeof fetch): Promise<string> {
  const res = await doFetch(link, { method: 'HEAD', redirect: 'manual', headers: { 'user-agent': REDIRECT_UA } })
  const to = res.headers.get('location')
  if (!to) throw new Error(`Could not follow the short link (HTTP ${res.status})`)
  return to
}

/**
 * Every photo in a shared album, from either link form (`photos.app.goo.gl/...` or `photos.google.com/share/...`).
 * The album must be shared ("anyone with the link"). Throws if Google's page no longer looks as expected.
 */
export async function fetchAlbum(link: string, opts: AlbumOptions = {}): Promise<Album> {
  const doFetch = opts.fetch ?? fetch
  const long = new URL(link).hostname === 'photos.google.com' ? link : await resolveShortLink(link, doFetch)
  const ref = parseAlbumUrl(long)
  if (!ref) throw new Error('Not a Google Photos shared-album link')

  const pageUrl = `${PHOTOS_HOST}/share/${ref.id}?key=${encodeURIComponent(ref.key)}`
  const res = await doFetch(pageUrl, { headers: { 'user-agent': PAGE_UA } })
  if (!res.ok) throw new Error(`Album page returned HTTP ${res.status} (is the album shared with "anyone with the link"?)`)
  const first = parseAlbumPage(await res.text())
  if (!first) throw new Error("Could not read the album: it may not be shared, or Google changed the share page")

  const raw = [...first.raw]
  let token = first.token
  for (let page = 1; token && page < MAX_PAGES; page++) {
    const body = new URLSearchParams({ 'f.req': JSON.stringify([[[RPC, JSON.stringify([ref.id, token, null, ref.key])]]]) })
    const r = await doFetch(`${PHOTOS_HOST}/_/PhotosUi/data/batchexecute`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', 'user-agent': PAGE_UA },
      body,
    })
    const next = r.ok ? parseBatchResponse(await r.text()) : null
    if (!next) throw new Error(`Could not read page ${page + 1} of the album (loaded ${raw.length} photos so far)`)
    raw.push(...next.raw)
    token = next.token
  }

  const seen = new Set<string>()
  const unique = raw.filter((r) => !seen.has(r[0]) && !!seen.add(r[0]))
  return { title: first.title ?? '', items: unique.map(toAlbumItem) }
}
