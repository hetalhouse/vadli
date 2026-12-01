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
