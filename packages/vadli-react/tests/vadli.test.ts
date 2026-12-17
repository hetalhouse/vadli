import { act, createElement, StrictMode, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The control itself is tested in the main package; here it is replaced by a recorder so the wrapper's job is what is under test.
const made: Fake[] = []
type Fake = { opts: Record<string, any>; el: HTMLElement; destroyed: boolean; view: string; setHeader: any; setFooter: any; setView: any; destroy: any; select: any }
vi.mock('@hetalhouse/vadli', () => ({
  createVadli: vi.fn((el: HTMLElement, opts: Record<string, any>) => {
    const f: Fake = {
      opts,
      el,
      destroyed: false,
      view: opts.view ?? 'cloud',
      setHeader: vi.fn(),
      setFooter: vi.fn(),
      setView: vi.fn(function (this: Fake, v: string) {
        f.view = v
      }),
      destroy: vi.fn(() => {
        f.destroyed = true
      }),
      select: vi.fn(),
    }
    made.push(f)
    return f
  }),
}))

import { createVadli } from '@hetalhouse/vadli'
import { Vadli, useVadli, type VadliProps } from '../src'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const ITEMS: any = [] // one array, as a real app would keep it (a new array means new photos)
let host: HTMLDivElement
let root: Root
// async act: the control is created a microtask after mount (see useVadli), and act flushes that
const render = (el: any) => act(async () => root.render(el))
const live = () => made.filter((m) => !m.destroyed)

beforeEach(() => {
  made.length = 0
  vi.mocked(createVadli).mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('<Vadli>', () => {
  it('creates the control in its element on mount and destroys it on unmount', async () => {
    await render(createElement(Vadli, { items: ITEMS, speed: 0 }))
    expect(live()).toHaveLength(1)
    expect(live()[0].el).toBe(host.firstElementChild)
    expect(live()[0].opts.speed).toBe(0)
    await act(async () => root.unmount())
    expect(made[0].destroy).toHaveBeenCalledTimes(1)
    root = createRoot(host)
  })

  it('survives StrictMode (mount, unmount, mount): exactly one control is ever built', async () => {
    await render(createElement(StrictMode, null, createElement(Vadli, { items: ITEMS })))
    expect(live()).toHaveLength(1)
    expect(made).toHaveLength(1) // the throwaway first mount built nothing: no wasted work, no early "ready"
  })

  it('events from a control that has been destroyed are not forwarded', async () => {
    const onReady = vi.fn()
    await render(createElement(Vadli, { items: ITEMS, onReady }))
    const old = live()[0]
    await render(createElement(Vadli, { apiKey: 'changed', onReady })) // a structural change: the old control is destroyed
    expect(old.destroyed).toBe(true)
    old.opts.onReady(['late']) // the destroyed one reports in late
    expect(onReady).not.toHaveBeenCalled()
    live()[0].opts.onReady(['real'])
    expect(onReady).toHaveBeenCalledTimes(1)
    expect(onReady).toHaveBeenCalledWith(['real'])
  })

  it('gives the box a size to fill, and passes className and style through', async () => {
    await render(createElement(Vadli, { items: ITEMS, className: 'album', style: { height: 480 } }))
    const div = host.firstElementChild as HTMLElement
    expect(div.className).toBe('album')
    expect(div.style.height).toBe('480px')
    expect(div.style.width).toBe('100%')
    expect(div.style.minHeight).toBe('240px')
  })

  it('calls the LATEST callbacks without restarting the control', async () => {
    const first = vi.fn()
    const second = vi.fn()
    await render(createElement(Vadli, { items: ITEMS, onExpand: first }))
    await render(createElement(Vadli, { items: ITEMS, onExpand: second }))
    expect(made).toHaveLength(1) // not recreated
    live()[0].opts.onExpand({ id: 'x' })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith({ id: 'x' })
  })

  it('a callback that goes away is simply not called (and adding one later works too), with no restart', async () => {
    const cb = vi.fn()
    await render(createElement(Vadli, { items: ITEMS, onExpand: cb }))
    await render(createElement(Vadli, { items: ITEMS, onExpand: undefined }))
    expect(made).toHaveLength(1)
    expect(() => live()[0].opts.onExpand({ id: 'x' })).not.toThrow()
    expect(cb).not.toHaveBeenCalled()
    await render(createElement(Vadli, { items: ITEMS, onExpand: cb }))
    live()[0].opts.onExpand({ id: 'y' })
    expect(cb).toHaveBeenCalledWith({ id: 'y' })
    expect(made).toHaveLength(1)
  })

  it('shareLink changes what the control does, so adding one starts it over (and it calls the latest)', async () => {
    const a = vi.fn(() => 'a')
    const b = vi.fn(() => 'b')
    await render(createElement(Vadli, { items: ITEMS }))
    expect(live()[0].opts.shareLink).toBeUndefined()
    await render(createElement(Vadli, { items: ITEMS, shareLink: a }))
    expect(made).toHaveLength(2)
    await render(createElement(Vadli, { items: ITEMS, shareLink: b }))
    expect(made).toHaveLength(2) // swapping one function for another is not a restart
    expect(live()[0].opts.shareLink({ id: 'x' })).toBe('b')
  })

  it('applies header, title, footer and view to the running control, without restarting it', async () => {
    await render(createElement(Vadli, { items: ITEMS, header: { title: 'A', subtitle: 'S' }, footer: { text: 'f' }, view: 'cloud' }))
    const v = live()[0]
    v.setHeader.mockClear()
    v.setFooter.mockClear()
    await render(createElement(Vadli, { items: ITEMS, header: { title: 'B', subtitle: 'S2' }, footer: { text: 'g' }, view: 'sheet' }))
    expect(made).toHaveLength(1)
    expect(v.setHeader).toHaveBeenLastCalledWith({ title: 'B', subtitle: 'S2' })
    expect(v.setFooter).toHaveBeenLastCalledWith({ text: 'g' })
    expect(v.setView).toHaveBeenCalledWith('sheet')
  })

  it('does not touch the control when a header / footer is re-passed with the same content', async () => {
    await render(createElement(Vadli, { items: ITEMS, header: { title: 'A' }, footer: { text: 'f' } }))
    const v = live()[0]
    v.setHeader.mockClear()
    v.setFooter.mockClear()
    await render(createElement(Vadli, { items: ITEMS, header: { title: 'A' }, footer: { text: 'f' } })) // new objects, same content
    expect(v.setHeader).not.toHaveBeenCalled()
    expect(v.setFooter).not.toHaveBeenCalled()
    expect(made).toHaveLength(1)
  })

  it('`title` is shorthand for header.title, and removing the header clears it', async () => {
    await render(createElement(Vadli, { items: ITEMS, title: 'Just a title' }))
    const v = live()[0]
    expect(v.setHeader).toHaveBeenLastCalledWith({ title: 'Just a title' })
    await render(createElement(Vadli, { items: ITEMS }))
    expect(v.setHeader).toHaveBeenLastCalledWith(null)
  })

  it('header and footer can be null to take them away', async () => {
    await render(createElement(Vadli, { items: ITEMS, header: { title: 'A' }, footer: { text: 'f' } }))
    const v = live()[0]
    expect(v.opts.header).toEqual({ title: 'A' })
    await render(createElement(Vadli, { items: ITEMS, header: null, footer: null }))
    expect(made).toHaveLength(1)
    expect(v.setHeader).toHaveBeenLastCalledWith(null)
    expect(v.setFooter).toHaveBeenLastCalledWith(null)
  })

  it('creates the control again when a structural option changes', async () => {
    await render(createElement(Vadli, { apiKey: 'k', folders: ['a'] }))
    await render(createElement(Vadli, { apiKey: 'k', folders: ['a'] })) // new array, same content: no restart
    expect(made).toHaveLength(1)
    await render(createElement(Vadli, { apiKey: 'k', folders: ['a', 'b'] }))
    expect(made).toHaveLength(2)
    expect(made[0].destroyed).toBe(true)
    expect(live()[0].opts.folders).toEqual(['a', 'b'])
  })

  it('compares `items` by reference: the same array is kept, a new array starts over', async () => {
    const items = [{ id: 'a' }] as any
    await render(createElement(Vadli, { items }))
    await render(createElement(Vadli, { items }))
    expect(made).toHaveLength(1)
    await render(createElement(Vadli, { items: [{ id: 'a' }] as any }))
    expect(made).toHaveLength(2)
  })

  it('a ref gives the running control', async () => {
    const ref = createRef<any>()
    await render(createElement(Vadli, { items: ITEMS, ref }))
    expect(ref.current).toBe(live()[0])
    ref.current.select('x')
    expect(live()[0].select).toHaveBeenCalledWith('x')
  })
})

describe('useVadli', () => {
  it('returns the ref to attach and the control once it exists', async () => {
    let seen: any
    function Probe(props: VadliProps) {
      const { ref, vadli } = useVadli(props)
      seen = vadli
      return createElement('section', { ref })
    }
    await render(createElement(Probe, { items: ITEMS }))
    expect(seen).toBe(live()[0])
    expect(live()[0].el.tagName).toBe('SECTION')
  })
})

describe('on the server', () => {
  it('renders the empty box and never creates the control', () => {
    const html = renderToString(createElement(Vadli, { items: ITEMS, className: 'album' }))
    expect(html).toContain('class="album"')
    expect(createVadli).not.toHaveBeenCalled()
  })
})
