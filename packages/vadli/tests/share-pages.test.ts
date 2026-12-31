import { describe, expect, it } from 'vitest'
import { buildSharePage, parseSharePagePath } from '../src/share'
import { buildSharePages, renderAlbumSharePage, renderSharePage } from '../src/share-pages'
import type { VadliItem } from '../src/types'

const F = '1PoxP3BEzQvYrAg5suIIwMhW7VQxOQW1u'
const ID = '1NaPQSFpAXTWLW2oYPqY22xuUJCrDrQJY'
const SITE = 'https://hetalhouse.github.io/vadli/'
const item = (over: Partial<VadliItem> = {}): VadliItem => ({
  id: ID, kind: 'image', name: 'IMG_0001.jpg', width: 6000, height: 4000, thumb: '', full: '', ...over,
})
const meta = (html: string, key: string) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html)?.[1]

describe('share page URLs', () => {
  it('builds <base>s/<file>/?f=<folders>', () => {
    expect(buildSharePage(SITE, { file: ID, folders: [F] })).toBe(`${SITE}s/${ID}/?f=${F}`)
    expect(buildSharePage('https://x.test/app', { file: ID, folders: [] })).toBe(`https://x.test/app/s/${ID}/`)
  })
  it('refuses ids that are not Drive ids', () => {
    expect(buildSharePage(SITE, { file: "../x'", folders: ["a'b"] })).toBe(`${SITE}s//`)
  })
  it('round-trips through the path parser, with and without a trailing slash and nested bases', () => {
    expect(parseSharePagePath(`/vadli/s/${ID}/`)).toEqual({ base: '/vadli/', file: ID })
    expect(parseSharePagePath(`/s/${ID}`)).toEqual({ base: '/', file: ID })
    expect(parseSharePagePath(`/a/b/s/${ID}/`)).toEqual({ base: '/a/b/', file: ID })
    expect(parseSharePagePath('/vadli/')).toBeNull()
    expect(parseSharePagePath('/vadli/s/short/')).toBeNull()
  })
})

describe('renderSharePage', () => {
  const html = renderSharePage(item(), { site: SITE, folders: [F] })

  it('carries the photo as the preview image (absolute https, 1200 wide, true aspect ratio)', () => {
    expect(meta(html, 'og:image')).toBe(`https://lh3.googleusercontent.com/d/${ID}=w1200`)
    expect(meta(html, 'twitter:image')).toBe(meta(html, 'og:image'))
    expect(meta(html, 'og:image:width')).toBe('1200')
    expect(meta(html, 'og:image:height')).toBe('800') // 6000x4000 -> 1200x800
    expect(meta(html, 'twitter:card')).toBe('summary_large_image')
  })
  it('has the page URL as canonical / og:url, and does not leak the file name into the preview', () => {
    expect(meta(html, 'og:url')).toBe(`${SITE}s/${ID}/?f=${F}`)
    expect(html).toContain(`<link rel="canonical" href="${SITE}s/${ID}/?f=${F}">`)
    expect(html).not.toContain('IMG_0001')
    expect(meta(html, 'og:title')).toBe('A photo shared with you')
  })
  it('sends people into the app with that photo open (meta refresh AND script)', () => {
    const app = `${SITE}?f=${F}#m=${ID}`
    expect(html).toContain(`<meta http-equiv="refresh" content="0; url=${app}">`)
    expect(html).toContain(`location.replace("${app}")`)
  })
  it('is not for search engines', () => {
    expect(html).toContain('<meta name="robots" content="noindex">')
  })
  it('uses video thumbnails the same way and a sensible ratio for portrait photos', () => {
    const v = renderSharePage(item({ kind: 'video', width: 1080, height: 1920 }), { site: SITE, folders: [F] })
    expect(meta(v, 'og:image:height')).toBe('2133')
    expect(meta(v, 'og:image:alt')).toContain('video')
  })
  it('says "video" in the preview of a video (not "a photo")', () => {
    const v = renderSharePage(item({ kind: 'video' }), { site: SITE, folders: [F] })
    expect(meta(v, 'og:title')).toBe('A video shared with you')
    expect(meta(v, 'og:description')).toBe('Open it in Vadli to watch it.')
    const p = renderSharePage(item(), { site: SITE, folders: [F] })
    expect(meta(p, 'og:title')).toBe('A photo shared with you')
  })
  it('counts photos and videos separately in the album preview', () => {
    const mix = [item({ id: 'a'.repeat(33) }), item({ id: 'b'.repeat(33) }), item({ id: 'c'.repeat(33), kind: 'video' })]
    expect(renderAlbumSharePage(mix, { site: SITE, folders: [F] })).toContain('2 photos and 1 video: the contact sheet.')
    expect(renderAlbumSharePage([mix[2], { ...mix[2], id: 'd'.repeat(33) }], { site: SITE, folders: [F] })).toContain('2 videos: the contact sheet.')
  })
  it('escapes everything that comes from options (no injection through title/description/site name)', () => {
    const evil = renderSharePage(item(), {
      site: SITE, folders: [F], title: `"><script>alert(1)</script>`, description: `a & b "c" <d>`, siteName: `x"y`,
    })
    expect(evil).not.toContain('<script>alert(1)')
    expect(meta(evil, 'og:title')).toBe('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(meta(evil, 'og:description')).toBe('a &amp; b &quot;c&quot; &lt;d&gt;')
    // the only <script> is our redirect
    expect(evil.match(/<script>/g)).toHaveLength(1)
  })
  it('works for a site not at the domain root', () => {
    const h = renderSharePage(item(), { site: 'https://example.com/photos/', folders: [] })
    expect(meta(h, 'og:url')).toBe(`https://example.com/photos/s/${ID}/`)
    expect(h).toContain(`url=https://example.com/photos/#m=${ID}`)
  })
})

describe('buildSharePages', () => {
  it('makes one page per valid item at s/<id>/index.html', () => {
    const pages = buildSharePages([item(), item({ id: '1AnotherFileIdAnotherFile' }), item({ id: 'bad id' })], { site: SITE, folders: [F] })
    expect(pages.map((p) => p.path)).toEqual([`s/${ID}/index.html`, 's/1AnotherFileIdAnotherFile/index.html'])
    expect(pages[1].html).toContain('1AnotherFileIdAnotherFile=w1200')
  })
})

describe('the album (contact sheet) share page', async () => {
  const { renderAlbumSharePage } = await import('../src/share-pages')
  const { buildViewSharePage } = await import('../src/share')
  const FOLDER = '1PoxP3BEzQvYrAg5suIIwMhW7VQxOQW1u'
  const item = (n: number): VadliItem => ({ id: `photo${String(n).padStart(8, '0')}`, kind: 'image', name: `p${n}.jpg`, width: 400, height: 300, thumb: `https://lh3.googleusercontent.com/d/photo${n}=w400`, full: `https://lh3.googleusercontent.com/d/photo${n}=w1600` })
  const o = { site: 'https://you.github.io/vadli/', folders: [FOLDER] }

  it('links to its own page under s/sheet/, carrying the folders for the 404 fallback', () => {
    expect(buildViewSharePage('https://you.github.io/vadli/', { folders: [FOLDER], view: 'sheet' })).toBe(`https://you.github.io/vadli/s/sheet/?f=${FOLDER}`)
    expect(buildViewSharePage('https://you.github.io/vadli', { folders: [], view: 'sheet' })).toBe('https://you.github.io/vadli/s/sheet/')
    expect(buildViewSharePage('https://you.github.io/vadli/', { folders: [FOLDER] })).toBe(`https://you.github.io/vadli/?f=${FOLDER}`) // the cloud: the site itself
    expect(buildViewSharePage('https://you.github.io/vadli/', { folders: ['x"><script>'], view: 'sheet' })).toBe('https://you.github.io/vadli/s/sheet/') // an id that is not an id is dropped
  })

  it('has Open Graph and Twitter tags: the title, how many photos, and a picture', () => {
    const html = renderAlbumSharePage([item(1), item(2), item(3)], { ...o, albumTitle: "Hetal & Brady's Wedding" })
    expect(html).toContain('<meta property="og:title" content="Hetal &amp; Brady&#39;s Wedding">')
    expect(html).toContain('<meta property="og:description" content="3 photos: the contact sheet. Tap one to open it.">')
    expect(html).toContain('<meta property="og:image" content="https://lh3.googleusercontent.com/d/photo1=w1200">') // the first photo, sized for a preview
    expect(html).toContain('<meta property="og:url" content="https://you.github.io/vadli/s/sheet/?f=' + FOLDER + '">')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">')
  })

  it('sends people on into the contact sheet', () => {
    const html = renderAlbumSharePage([item(1)], o)
    expect(html).toContain(`<meta http-equiv="refresh" content="0; url=https://you.github.io/vadli/?f=${FOLDER}#v=sheet">`)
    expect(html).toContain('location.replace(')
    expect(html).toContain('#v=sheet')
  })

  it('uses the picture it is given, a plural only when there are several, and escapes what it prints', () => {
    const html = renderAlbumSharePage([item(1)], { ...o, albumTitle: '<b>"x"</b>', image: 'https://x.test/hero.jpg?a=1&b=2' })
    expect(html).toContain('content="1 photo: the contact sheet.')
    expect(html).toContain('content="https://x.test/hero.jpg?a=1&amp;b=2"')
    expect(html).not.toContain('<b>"x"</b>')
    expect(html).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;')
  })

  it('still makes a page for an empty album (the site\'s icon as the picture)', () => {
    const html = renderAlbumSharePage([], o)
    expect(html).toContain('0 photos')
    expect(html).toContain('https://you.github.io/vadli/apple-touch-icon.png')
  })
})
