import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchFeed, feedId, parseFeed } from '../src/feed'

// The shape of the ImageCloud fiddle's photo-album.json (Media RSS, run through an XML-to-JSON pass).
const rss = {
  rss: {
    channel: {
      item: [
        { title: '_24_00045.jpg', 'media:group': { 'media:content': { $: { url: 'resources/images/album/000.jpg', width: '400', height: '400' } } } },
        { title: '_24_00033.jpg', 'media:group': { 'media:content': { $: { url: 'resources/images/album/001.jpg', width: '400', height: '300' } } } },
      ],
    },
  },
}

describe('parseFeed', () => {
  it('reads Media RSS as JSON and resolves relative picture URLs against the feed address', () => {
    const items = parseFeed(rss, 'https://example.com/fiddles/album/photo-album.json')
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      kind: 'image',
      name: '_24_00045.jpg',
      width: 400,
      height: 400,
      thumb: 'https://example.com/fiddles/album/resources/images/album/000.jpg',
      full: 'https://example.com/fiddles/album/resources/images/album/000.jpg',
    })
    expect(items[1].height).toBe(300) // sizes are numbers, whatever the JSON had
  })

  it('a single <item> (an XML-to-JSON pass gives an object, not a list) still works', () => {
    const one = { rss: { channel: { item: rss.rss.channel.item[0] } } }
    expect(parseFeed(one, 'https://x.test/a.json')).toHaveLength(1)
  })

  it('prefers the biggest content and the smallest thumbnail when there are several', () => {
    const data = {
      rss: {
        channel: {
          item: [
            {
              title: 'sized',
              'media:group': {
                'media:content': [{ $: { url: 'small.jpg', width: '100', height: '100' } }, { $: { url: 'big.jpg', width: '1600', height: '1200' } }],
                'media:thumbnail': [{ $: { url: 't288.jpg', width: '288', height: '216' } }, { $: { url: 't72.jpg', width: '72', height: '54' } }],
              },
            },
          ],
        },
      },
    }
    const [it] = parseFeed(data, 'https://x.test/a.json')
    expect(it.full).toBe('https://x.test/big.jpg')
    expect(it.thumb).toBe('https://x.test/t72.jpg')
    expect([it.width, it.height]).toEqual([1600, 1200])
  })

  it('reads a plain list, with common field names', () => {
    const items = parseFeed([{ url: 'a.jpg', title: 'A', width: 800, height: 600 }, { src: 'b.jpg', name: 'B', thumb: 'b-small.jpg' }, { image: 'c.jpg', caption: 'C' }], 'https://x.test/dir/feed.json')
    expect(items.map((i) => i.name)).toEqual(['A', 'B', 'C'])
    expect(items[1].thumb).toBe('https://x.test/dir/b-small.jpg')
    expect(items[1].full).toBe('https://x.test/dir/b.jpg')
    expect([items[2].width, items[2].height]).toEqual([400, 300]) // unknown size: a 4:3 box, so the tile still has a shape
  })

  it('finds the list under items / photos / images / entries', () => {
    for (const key of ['items', 'photos', 'images', 'entries']) expect(parseFeed({ [key]: [{ url: 'a.jpg' }] }, 'https://x.test/f.json')).toHaveLength(1)
  })

  it('skips entries without a picture, and keeps a repeated picture once', () => {
    const items = parseFeed([{ title: 'no picture' }, null, 'junk', { url: 'a.jpg' }, { url: 'a.jpg' }], 'https://x.test/f.json')
    expect(items).toHaveLength(1)
  })

  it('gives stable, distinct ids shaped like Drive ids (so share links and saved picks accept them)', () => {
    const a = parseFeed(rss, 'https://x.test/f.json')
    const b = parseFeed(rss, 'https://x.test/f.json')
    expect(a.map((i) => i.id)).toEqual(b.map((i) => i.id)) // the same feed, the same ids
    expect(new Set(a.map((i) => i.id)).size).toBe(2)
    for (const i of a) expect(i.id).toMatch(/^[A-Za-z0-9_-]{10,}$/)
    expect(feedId('https://x.test/a.jpg')).not.toBe(feedId('https://x.test/b.jpg'))
  })

  it('keeps an id the feed supplies, when it is usable', () => {
    expect(parseFeed([{ id: 'photo-0001-abc', url: 'a.jpg' }, { id: 'short', url: 'b.jpg' }], 'https://x.test/f.json').map((i) => i.id.startsWith('feed') ? 'made' : i.id)).toEqual(['photo-0001-abc', 'made'])
  })

  it('returns nothing for data it does not recognise', () => {
    for (const bad of [null, undefined, 42, 'text', {}, { rss: {} }, { items: 'nope' }]) expect(parseFeed(bad, 'https://x.test/f.json')).toEqual([])
  })
})

describe('fetchFeed', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (res: Partial<Response> & { json?: () => Promise<unknown> }) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, ...res })))

  it('fetches the JSON and resolves pictures against the address it came from', async () => {
    stub({ json: async () => rss })
    const items = await fetchFeed('https://example.com/a/photo-album.json')
    expect(fetch).toHaveBeenCalledWith('https://example.com/a/photo-album.json', undefined)
    expect(items[0].full).toBe('https://example.com/a/resources/images/album/000.jpg')
  })

  it('says what went wrong: an error status, or JSON that is not JSON', async () => {
    stub({ ok: false, status: 404 })
    await expect(fetchFeed('https://example.com/missing.json')).rejects.toThrow(/404/)
    stub({ json: async () => { throw new SyntaxError('x') } })
    await expect(fetchFeed('https://example.com/bad.json')).rejects.toThrow(/isn't valid JSON/)
  })
})
