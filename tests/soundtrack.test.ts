import { describe, expect, it } from 'vitest'
import { appleMusicEmbed } from '../src/soundtrack'

describe('appleMusicEmbed', () => {
  it('turns a playlist link into the embed address (tall player)', () => {
    expect(appleMusicEmbed('https://music.apple.com/us/playlist/wedding-songs/pl.u-8aAVXXLtKYxeXs')).toEqual({
      url: 'https://embed.music.apple.com/us/playlist/wedding-songs/pl.u-8aAVXXLtKYxeXs',
      kind: 'playlist',
      tall: true,
    })
  })
  it('accepts an already-embed link, other storefronts, albums and stations', () => {
    expect(appleMusicEmbed('https://embed.music.apple.com/gb/album/x/12345')?.kind).toBe('album')
    expect(appleMusicEmbed('https://music.apple.com/in/playlist/a/pl.abc')?.url).toContain('/in/playlist/')
    expect(appleMusicEmbed('https://music.apple.com/us/station/x/ra.1')).toMatchObject({ kind: 'station', tall: false })
  })
  it('keeps a song\'s i= id and drops every other query parameter and the fragment', () => {
    const e = appleMusicEmbed('https://music.apple.com/us/album/x/123?i=456&utm_source=a&app=music#frag')!
    expect(e.url).toBe('https://embed.music.apple.com/us/album/x/123?i=456')
    expect(appleMusicEmbed('https://music.apple.com/us/playlist/x/pl.u-1?l=en&ls=1')!.url).toBe('https://embed.music.apple.com/us/playlist/x/pl.u-1')
  })
  it('uses the compact player for a single song', () => {
    expect(appleMusicEmbed('https://music.apple.com/us/song/x/123')).toMatchObject({ kind: 'song', tall: false })
  })
  it('trims whitespace', () => {
    expect(appleMusicEmbed('  https://music.apple.com/us/playlist/x/pl.u-1\n')).not.toBeNull()
  })
  it('rejects anything that is not an https Apple Music link', () => {
    for (const bad of [
      '', 'not a url', 'http://music.apple.com/us/playlist/x/pl.u-1', 'https://evil.com/us/playlist/x/pl.u-1',
      'https://music.apple.com.evil.com/us/playlist/x/pl.u-1', 'https://evil.com/?u=https://music.apple.com/us/playlist/x/pl.u-1',
      'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', 'javascript:alert(1)', 'https://music.apple.com/',
      'https://music.apple.com/us/artist/x/123', 'https://music.apple.com/usa/playlist/x/pl.u-1', 'https://music.apple.com/us/playlist',
    ])
      expect(appleMusicEmbed(bad), bad).toBeNull()
  })
  it('rejects path segments that could break out of the address', () => {
    expect(appleMusicEmbed('https://music.apple.com/us/playlist/x"onload=alert(1)/pl.u-1')).toBeNull()
    expect(appleMusicEmbed('https://music.apple.com/us/playlist/x y/pl.u-1')?.url).not.toContain(' ')
  })
})

import { readFileSync } from 'node:fs'
import { extractPlaylistSongIds, tracksFromLookup } from '../src/soundtrack'

const page = readFileSync('tests/fixtures/apple-playlist.html', 'utf8')
const lookup = JSON.parse(readFileSync('tests/fixtures/itunes-lookup.json', 'utf8'))

describe('playlist -> tracks (real, trimmed Apple responses)', () => {
  it('reads the song ids out of the playlist page, in order', () => {
    expect(extractPlaylistSongIds(page)).toEqual(['1522281408', '1499527415', '268027373'])
  })
  it('returns nothing for a page without the data, or with broken data', () => {
    expect(extractPlaylistSongIds('<html></html>')).toEqual([])
    expect(extractPlaylistSongIds('<script type="application/json" id="serialized-server-data">{nope</script>')).toEqual([])
  })
  it('builds tracks in playlist order with a 300px artwork and an https preview', () => {
    const tracks = tracksFromLookup(lookup.results, ['268027373', '1522281408'])
    expect(tracks.map((t) => t.title)).toEqual([lookup.results.find((r: { trackId: number }) => r.trackId === 268027373).trackName, 'I Found You (feat. Kwesi)'])
    expect(tracks[1]).toMatchObject({ artist: 'King Topher' })
    expect(tracks[1].preview).toMatch(/^https:\/\/audio-ssl\.itunes\.apple\.com\//)
    expect(tracks[1].artwork).toMatch(/\/300x300bb\.jpg$/)
  })
  it('drops songs with no preview or an insecure one, and ids Apple did not return', () => {
    const t = tracksFromLookup(
      [{ trackId: 1, trackName: 'a', previewUrl: 'http://x/y.m4a' }, { trackId: 2, trackName: 'b' }, { trackId: 3, trackName: 'c', previewUrl: 'https://x/y.m4a' }],
      ['1', '2', '3', '99'],
    )
    expect(t.map((x) => x.title)).toEqual(['c'])
  })
})
