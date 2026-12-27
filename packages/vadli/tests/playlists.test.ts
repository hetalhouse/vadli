import { describe, expect, it } from 'vitest'
import { appleMusicEmbed } from '../src/soundtrack'
import playlists from '../../../demo/playlists.json'

describe('the demo\'s playlists (demo/playlists.json)', () => {
  it('Friday\'s is a public Apple Music playlist link that Vadli accepts (a typo would silently mean no music)', () => {
    expect(playlists.friday).toMatch(/^https:\/\/music\.apple\.com\/us\/playlist\/[^/]+\/pl\.u-[A-Za-z0-9]+$/)
    const e = appleMusicEmbed(playlists.friday)
    expect(e).not.toBeNull()
    expect(e!.kind).toBe('playlist')
  })
})
