import { describe, expect, it, vi } from 'vitest'
import { fetchAlbum, parseAlbumPage, parseAlbumUrl, parseBatchResponse, toAlbumItem } from '../src/album'
import { sizedThumb } from '../src/drive'
import { renderSharePage } from '../src/share-pages'

// Synthetic data shaped like Google's share page (ids and URLs are made up).
const ALBUM_ID = 'AF1QipAlbumIdAlbumIdAlbumIdAlbumId'
const KEY = 'a2V5a2V5a2V5'
const LONG = `https://photos.google.com/share/${ALBUM_ID}?key=${KEY}`
const SHORT = 'https://photos.app.goo.gl/abc123'

const raw = (n: number, w = 4000, h = 3000) => [
  `AF1QipMediaKey${String(n).padStart(8, '0')}Xyz`,
  [`https://lh3.googleusercontent.com/pw/AP1Gcz${n}Token_-abc`, w, h, null, null],
  1795608909531 + n,
  'dedupe',
  0,
]

const pageHtml = (items: unknown[], token: string | null, title = 'My Album') =>
  `<html><script>AF_initDataCallback({key: 'ds:0', hash: '1', data:[], sideChannel: {}});</script>` +
  `<script nonce="x">AF_initDataCallback({key: 'ds:1', hash: '2', data:${JSON.stringify([{}, items, token, [ALBUM_ID, title]])}, sideChannel: {}});</script></html>`

const batch = (items: unknown[], token: string | null) =>
  `)]}'\n${JSON.stringify([['wrb.fr', 'snAcKc', JSON.stringify([null, items, token])]])}`

describe('parseAlbumUrl', () => {
  it('reads the id and key from a long share link', () => {
    expect(parseAlbumUrl(`${LONG}&pli=1`)).toEqual({ id: ALBUM_ID, key: KEY })
  })
  it('rejects other links', () => {
    expect(parseAlbumUrl('https://example.com/share/abc?key=1')).toBeNull()
    expect(parseAlbumUrl(`https://photos.google.com/share/${ALBUM_ID}`)).toBeNull() // no key
    expect(parseAlbumUrl('nope')).toBeNull()
  })
})

describe('toAlbumItem', () => {
  it('makes a photo with resize and original URLs, flagged as not script-fetchable', () => {
    const r = raw(1, 5802, 3868) as any
    const item = toAlbumItem(r, 0)
    expect(item).toMatchObject({ id: r[0], kind: 'image', name: 'photo-001.jpg', width: 5802, height: 3868, corsFetch: false })
    expect(item.thumb).toBe('https://lh3.googleusercontent.com/pw/AP1Gcz1Token_-abc=w400')
    expect(item.full).toBe('https://lh3.googleusercontent.com/pw/AP1Gcz1Token_-abc=w1600')
    expect(item.download).toBe('https://lh3.googleusercontent.com/pw/AP1Gcz1Token_-abc=d')
  })
  it('strips a size suffix already on the URL', () => {
    const r = raw(2) as any
    r[1][0] += '=w600-h315-p-k'
    expect(toAlbumItem(r, 1).thumb).toBe('https://lh3.googleusercontent.com/pw/AP1Gcz2Token_-abc=w400')
  })
})

describe('parseAlbumPage', () => {
  it('finds the data block with the photos, plus title and next-page token', () => {
    const page = parseAlbumPage(pageHtml([raw(1), raw(2)], 'NEXT', 'Wedding'))!
    expect(page.title).toBe('Wedding')
    expect(page.raw).toHaveLength(2)
    expect(page.token).toBe('NEXT')
  })
  it('has no token on a single-page album', () => {
    expect(parseAlbumPage(pageHtml([raw(1)], null))!.token).toBeUndefined()
  })
  it('skips entries that are not photos', () => {
    const page = parseAlbumPage(pageHtml([raw(1), ['key', ['https://example.com/x.jpg', 10, 10]], 'junk'], null))!
    expect(page.raw).toHaveLength(1)
  })
  it('returns null when the page has no album data (Google changed it, or the album is private)', () => {
    expect(parseAlbumPage('<html>Sign in</html>')).toBeNull()
  })
})

describe('parseBatchResponse', () => {
  it('reads the next page', () => {
    const p = parseBatchResponse(batch([raw(3)], 'MORE'))!
    expect(p.raw).toHaveLength(1)
    expect(p.token).toBe('MORE')
  })
  it('returns null for garbage or a missing RPC row', () => {
    expect(parseBatchResponse('not json')).toBeNull()
    expect(parseBatchResponse(`)]}'\n[["wrb.fr","other","[]"]]`)).toBeNull()
  })
})

describe('fetchAlbum', () => {
  /** Fake Google: the short link redirects, the share page serves page 1, batchexecute serves the rest. */
  function fakeGoogle(pages: unknown[][], opts: { shortStatus?: number } = {}) {
    return vi.fn(async (input: any, init: any = {}) => {
      const url = String(input)
      if (url === SHORT) {
        return opts.shortStatus
          ? new Response(null, { status: opts.shortStatus })
          : new Response(null, { status: 302, headers: { location: LONG } })
      }
      if (url.startsWith('https://photos.google.com/share/')) {
        return new Response(pageHtml(pages[0], pages.length > 1 ? 'T1' : null))
      }
      if (url.endsWith('/batchexecute')) {
        const sent = JSON.parse(JSON.parse(new URLSearchParams(init.body).get('f.req')!)[0][0][1])
        expect(sent[0]).toBe(ALBUM_ID)
        expect(sent[3]).toBe(KEY)
        const i = Number(/^T(\d+)$/.exec(sent[1])![1])
        return new Response(batch(pages[i], i + 1 < pages.length ? `T${i + 1}` : null))
      }
      return new Response('?', { status: 404 })
    })
  }

  it('follows a short link and pages through the whole album', async () => {
    const f = fakeGoogle([[raw(1), raw(2)], [raw(3)], [raw(4), raw(5)]])
    const album = await fetchAlbum(SHORT, { fetch: f as any })
    expect(album.title).toBe('My Album')
    expect(album.items.map((i) => i.name)).toEqual(['photo-001.jpg', 'photo-002.jpg', 'photo-003.jpg', 'photo-004.jpg', 'photo-005.jpg'])
    expect(f.mock.calls.filter((c) => String(c[0]).endsWith('/batchexecute'))).toHaveLength(2)
  })

  it('takes a long link directly (no redirect call) and de-duplicates by media key', async () => {
    const f = fakeGoogle([[raw(1), raw(2)], [raw(2), raw(3)]])
    const album = await fetchAlbum(LONG, { fetch: f as any })
    expect(album.items).toHaveLength(3)
    expect(f.mock.calls.some((c) => String(c[0]) === SHORT)).toBe(false)
  })

  it('explains a short link that does not redirect', async () => {
    await expect(fetchAlbum(SHORT, { fetch: fakeGoogle([[raw(1)]], { shortStatus: 404 }) as any })).rejects.toThrow(/short link.*404/)
  })

  it('explains a page it cannot read', async () => {
    const f = vi.fn(async () => new Response('<html>Sign in</html>'))
    await expect(fetchAlbum(LONG, { fetch: f as any })).rejects.toThrow(/Could not read the album/)
  })

  it('fails loudly rather than returning a partial album when a later page breaks', async () => {
    const f = vi.fn(async (input: any) =>
      String(input).endsWith('/batchexecute') ? new Response('boom', { status: 500 }) : new Response(pageHtml([raw(1)], 'T1')),
    )
    await expect(fetchAlbum(LONG, { fetch: f as any })).rejects.toThrow(/page 2.*1 photos/)
  })

  it('rejects a link that is not a Photos album', async () => {
    await expect(fetchAlbum('https://photos.google.com/u/0/', { fetch: vi.fn() as any })).rejects.toThrow(/shared-album link/)
  })
})

describe('album items elsewhere in the library', () => {
  it('sizedThumb resizes Google Photos URLs like Drive ones', () => {
    const t = 'https://lh3.googleusercontent.com/pw/AP1GczToken_-abc=w400'
    expect(sizedThumb(t, 300, 2)).toBe('https://lh3.googleusercontent.com/pw/AP1GczToken_-abc=w800')
    expect(sizedThumb('https://example.com/a=w400', 300)).toBe('https://example.com/a=w400')
  })

  it("the share page's preview image comes from the item, not a Drive id", () => {
    const item = toAlbumItem(raw(1) as any, 0)
    const html = renderSharePage(item, { site: 'https://x.github.io/vadli/', folders: [] })
    expect(html).toContain('og:image" content="https://lh3.googleusercontent.com/pw/AP1Gcz1Token_-abc=w1200"')
  })
})
