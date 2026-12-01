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
