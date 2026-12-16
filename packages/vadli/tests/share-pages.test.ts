import { describe, expect, it } from 'vitest'
import { buildSharePage, parseSharePagePath } from '../src/share'
import { buildSharePages, renderSharePage } from '../src/share-pages'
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
