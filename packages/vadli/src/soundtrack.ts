import type { SoundtrackTrack } from './player'

export type AppleMusicKind = 'playlist' | 'album' | 'station' | 'song' | 'music-video'

export interface AppleMusicEmbed {
  /** The embed.music.apple.com address for the iframe. */
  url: string
  kind: AppleMusicKind
  /** Playlists and albums get Apple's tall track-list player; singles get the compact one. */
  tall: boolean
}

const KINDS: AppleMusicKind[] = ['playlist', 'album', 'station', 'song', 'music-video']

/**
 * Turn an Apple Music link (`https://music.apple.com/us/playlist/<name>/pl.u-...`) into the address of Apple's
 * embeddable player. Only https links on music.apple.com / embed.music.apple.com are accepted (anything else
 * returns null), and only the path (plus a song's `i=` id) is kept, so nothing else from the link ends up in an iframe.
 */
export function appleMusicEmbed(input: string): AppleMusicEmbed | null {
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || (u.hostname !== 'music.apple.com' && u.hostname !== 'embed.music.apple.com')) return null
  const parts = u.pathname.split('/').filter(Boolean) // [storefront, kind, (slug,) id]
  const kind = parts[1] as AppleMusicKind
  if (parts.length < 3 || !/^[a-z]{2}$/.test(parts[0]) || !KINDS.includes(kind)) return null
  if (!parts.every((p) => /^[\w.~%:+@-]+$/.test(p))) return null
  const out = new URL(`https://embed.music.apple.com/${parts.join('/')}`)
  const song = u.searchParams.get('i')
  if (song && /^\d+$/.test(song)) out.searchParams.set('i', song)
  return { url: out.toString(), kind, tall: kind === 'playlist' || kind === 'album' }
}

/** The ids of the songs in an Apple Music playlist page, in playlist order (they sit in the page's server data). */
export function extractPlaylistSongIds(html: string): string[] {
  const m = /<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/.exec(html)
  if (!m) return []
  let data: unknown
  try {
    data = JSON.parse(m[1])
  } catch {
    return []
  }
  const ids: string[] = []
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk)
    else if (o && typeof o === 'object') {
      const rec = o as Record<string, unknown>
      const cd = rec.contentDescriptor as { kind?: string; identifiers?: { storeAdamID?: string } } | undefined
      // a track row: has a title + artist and points at a song
      if ('artistName' in rec && 'title' in rec && cd?.kind === 'song' && cd.identifiers?.storeAdamID) {
        ids.push(String(cd.identifiers.storeAdamID))
        return
      }
      Object.values(rec).forEach(walk)
    }
  }
  walk(data)
  return [...new Set(ids)]
}

export interface ItunesLookupResult {
  trackId?: number
  trackName?: string
  artistName?: string
  previewUrl?: string
  artworkUrl100?: string
}

/** Turn iTunes Lookup results into playable tracks, in `ids` order, dropping songs that have no preview. */
export function tracksFromLookup(results: ItunesLookupResult[], ids: string[]): SoundtrackTrack[] {
  const byId = new Map(results.filter((r) => r.trackId).map((r) => [String(r.trackId), r]))
  const out: SoundtrackTrack[] = []
  for (const id of ids) {
    const r = byId.get(id)
    if (!r?.previewUrl || !/^https:\/\//.test(r.previewUrl)) continue
    out.push({
      title: r.trackName ?? 'Untitled',
      artist: r.artistName ?? '',
      preview: r.previewUrl,
      artwork: r.artworkUrl100?.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, '/300x300bb.$2'),
    })
  }
  return out
}
