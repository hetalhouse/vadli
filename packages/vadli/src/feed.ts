import type { VadliItem } from './types'

/**
 * A JSON photo feed as a source: the photos come from a JSON file instead of Drive. Two shapes are understood:
 *
 * - **Media RSS as JSON** (what a Picasa / Google Photos album feed becomes after an XML-to-JSON pass): `rss.channel.item[]`,
 *   each with a `title` and `media:group` / `media:content` whose `$` holds `url`, `width` and `height` (and optionally a
 *   `media:thumbnail`). This is the shape of the ImageCloud fiddle's `photo-album.json`.
 * - **A plain list**: an array (or `{ items }` / `{ photos }` / `{ images }` / `{ entries }`) of `{ url, thumb?, title?, width?, height?, id? }`.
 *
 * Relative URLs are resolved against the JSON file's own address, so a feed and its pictures can sit side by side.
 */

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const asArray = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v])
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(text(v))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Where the list of entries is, for the shapes above. */
function entriesOf(data: unknown): unknown[] {
  if (Array.isArray(data)) return data
  if (!isObj(data)) return []
  const channel = isObj(data.rss) ? data.rss.channel : data.channel
  if (isObj(channel)) return asArray(channel.item)
  for (const k of ['items', 'photos', 'images', 'entries']) if (Array.isArray(data[k])) return data[k] as unknown[]
  if (isObj(data.feed)) return asArray(data.feed.entry)
  return []
}

/** The `$` attributes of a Media RSS element (xml2js puts them there), or the element itself when it is already flat. */
const attrs = (v: unknown): Json => (isObj(v) ? (isObj(v.$) ? v.$ : v) : {})

/** A short, stable id for a URL (FNV-1a), shaped like a Drive id so share links and saved picks accept it. */
export function feedId(url: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `feed${h.toString(16).padStart(8, '0')}`
}

function resolve(u: string, base: string | undefined): string {
  if (!u) return ''
  try {
    return base ? new URL(u, base).href : u
  } catch {
    return u
  }
}

/** One entry to an item, or null when it has no picture. */
function toItem(entry: unknown, base: string | undefined): VadliItem | null {
  if (!isObj(entry)) return null
  const group = isObj(entry['media:group']) ? entry['media:group'] : entry
  // Media RSS: take the largest content, and the smallest thumbnail if there is one
  const contents = asArray(group['media:content']).map(attrs).filter((c) => text(c.url))
  const biggest = [...contents].sort((a, b) => num(b.width) * num(b.height) - num(a.width) * num(a.height))[0]
  const thumbs = asArray(group['media:thumbnail']).map(attrs).filter((c) => text(c.url))
  const smallest = [...thumbs].sort((a, b) => num(a.width) * num(a.height) - num(b.width) * num(b.height))[0]

  const full = resolve(text(biggest?.url) || text(entry.url) || text(entry.src) || text(entry.image) || text(entry.full), base)
  if (!full) return null
  const thumb = resolve(text(smallest?.url) || text(entry.thumb) || text(entry.thumbnail) || text(entry.preview), base) || full
  const width = num(biggest?.width) || num(entry.width) || 400
  const height = num(biggest?.height) || num(entry.height) || Math.round((width * 3) / 4)
  return {
    id: text(entry.id) && /^[A-Za-z0-9_-]{10,}$/.test(text(entry.id)) ? text(entry.id) : feedId(full),
    kind: 'image',
    name: text(entry.title) || text(entry.name) || text(entry.caption) || full.split('/').pop() || 'photo',
    width,
    height,
    thumb,
    full,
  }
}

/**
 * Turn feed JSON (see the shapes above) into Vadli items. Entries without a picture are skipped, and repeated pictures
 * are kept once. `base` is the address relative URLs are resolved against (normally the JSON file's own URL).
 */
export function parseFeed(data: unknown, base?: string): VadliItem[] {
  const seen = new Set<string>()
  const out: VadliItem[] = []
  for (const entry of entriesOf(data)) {
    const item = toItem(entry, base)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

/** Load a JSON feed from a URL (the server must allow it: same origin, or CORS) and turn it into items. */
export async function fetchFeed(url: string, init?: RequestInit): Promise<VadliItem[]> {
  const where = new URL(url, typeof location !== 'undefined' ? location.href : undefined).href
  const res = await fetch(where, init)
  if (!res.ok) throw new Error(`Couldn't load the photo feed (${res.status}): ${where}`)
  let data: unknown
  try {
    data = await res.json()
  } catch {
    throw new Error(`The photo feed isn't valid JSON: ${where}`)
  }
  return parseFeed(data, where)
}
