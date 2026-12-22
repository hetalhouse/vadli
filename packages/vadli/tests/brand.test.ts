import { describe, expect, it } from 'vitest'
import { DEFAULT_BRAND, resolveBrand } from '../src/brand'

describe('resolveBrand', () => {
  it('is "Made with Vadli" linking home by default (undefined or true)', () => {
    for (const v of [undefined, true]) expect(resolveBrand(v)).toEqual({ label: 'Made with Vadli', href: 'https://hetalhouse.github.io/', host: 'hetalhouse.github.io' })
    expect(DEFAULT_BRAND.href).toBe('https://hetalhouse.github.io/')
  })
  it('can be switched off', () => expect(resolveBrand(false)).toBeNull())
  it('takes a label and a link, and shows the address people read (host and path, no scheme or trailing slash)', () => {
    expect(resolveBrand({ label: 'Our album', href: 'https://example.com/wedding/' })).toEqual({ label: 'Our album', href: 'https://example.com/wedding/', host: 'example.com/wedding' })
    expect(resolveBrand({ href: 'http://example.com' })?.host).toBe('example.com')
  })
  it('keeps the default label when it is blank, and the default link when the one given is not http(s) or not a link', () => {
    expect(resolveBrand({ label: '   ' })?.label).toBe('Made with Vadli')
    for (const href of ['javascript:alert(1)', 'data:text/html,hi', 'mailto:a@b.c', 'not a url', '']) expect(resolveBrand({ href })?.href).toBe('https://hetalhouse.github.io/')
  })
})
