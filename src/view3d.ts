/**
 * A 3D contact sheet (prototype): the photos as one curved CRT screen in a three.js scene, built on @hetalhouse/cathode's
 * stage. Wheel / drag scrolls the wall, the lens magnifies what the pointer is over, a click flies the camera to a viewer
 * panel for that photo (← → step, Esc closes).
 *
 * Kept out of the main bundle on purpose: it needs cathode, three and vue, which stay optional peer dependencies
 * (the 2D cloud and contact sheet don't). Import it from its own module: `import { createView3D } from '@hetalhouse/vadli/...'`.
 *
 * Images become WebGL textures here, so they must be CORS-readable: Drive thumbnails are; Google Photos album images are
 * not, so an album item needs `texture` (a same-origin copy, see scripts/fetch-album.mjs --thumbs).
 */
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CathodeStage3D, CathodeSurface } from '@hetalhouse/cathode'
import type { PanelContent, StageCameraPose, StageControls } from '@hetalhouse/cathode'
import { createQueue } from './queue'
import { cellAt, containRect, layoutPhotoWall, maxScroll, scrollToCell, visibleRange } from './photowall'
import type { VadliItem } from './types'

export interface View3DOptions {
  items: VadliItem[]
  /** Title bar of the wall panel. */
  title?: string
  /** CRT bend of the panels, -45..45 (negative = concave). Default 8. */
  curvature?: number
  /** Cells are at least this wide in the wall's logical px; a bigger panel gets more columns. Default 150. */
  minCellW?: number
  /** Show the cathode magnifier lens over the wall. Default true. */
  magnify?: boolean
}

export interface View3D {
  stage: CathodeStage3D
  /** Open photo `id` in the viewer (flies the camera to it). */
  open(id: string): void
  /** Close the viewer and fly back. */
  close(): void
  /** The id shown in the viewer, or null. */
  readonly current: string | null
  dispose(): void
}

const BG = '#050806'
const CELL = '#0b120d'
const ACCENT = '#5dff8f'
const DIM = '#2a3d30'
const GAP = 2
const CACHE_CAP = 220

const abs = (u: string) => new URL(u, document.baseURI).href
/** The image the 3D view paints for an item's thumbnail: the same-origin copy if there is one. */
const thumbUrl = (i: VadliItem) => abs(i.texture ?? i.thumb)

/** CORS-mode image loading through vadli's throttle-proof queue, with an LRU of decoded images. */
function createImages(onChange: () => void) {
  const cache = new Map<string, HTMLImageElement>()
  const pending = new Set<string>()
  const failed = new Set<string>()
  const queue = createQueue({ concurrency: 6 })
  return {
    get(url: string) {
      const img = cache.get(url)
      if (img) {
        cache.delete(url) // touch: most recently used goes last
        cache.set(url, img)
      }
      return img
    },
    failed: (url: string) => failed.has(url),
    want(url: string) {
      if (cache.has(url) || pending.has(url) || failed.has(url)) return
      pending.add(url)
      void queue
        .push({
          alive: () => true,
          run: () =>
            new Promise<boolean>((resolve) => {
              const img = new Image()
              img.crossOrigin = 'anonymous' // a texture needs a clean (untainted) canvas
              img.decoding = 'async'
              img.onload = () => {
                cache.set(url, img)
                resolve(true)
              }
              img.onerror = () => resolve(false)
              img.src = url
            }),
        })
        .then((ok) => {
          pending.delete(url)
          if (!ok) failed.add(url)
          onChange()
        })
    },
    /** Drop the oldest decoded images beyond `cap`, never the ones in `keep`. */
    evict(keep: Set<string>, cap = CACHE_CAP) {
      for (const url of cache.keys()) {
        if (cache.size <= cap) break
        if (!keep.has(url)) cache.delete(url)
      }
    },
    clear() {
      cache.clear()
    },
  }
}
type Images = ReturnType<typeof createImages>

type WallContent = PanelContent & {
  hovered: number
  select(i: number): void
  readonly scrollY: number
  readonly cols: number
}

/** The scrolling grid of thumbnails: a stage panel's content. */
function wallContent(o: {
  width: number
  height: number
  items: VadliItem[]
  images: Images
  minCellW: number
  onOpen(i: number): void
}): WallContent {
  let invalidate = () => {}
  let scrollY = 0
  let hovered = -1
  let selected = -1
  let dragged = 0
  const aspect = 0.75

  const layout = () => layoutPhotoWall({ count: o.items.length, width: content.width, minCellW: o.minCellW, aspect, scrollY })
  const limit = () => maxScroll(layout().totalH, content.height)
  const scrollBy = (dy: number) => {
    const next = Math.max(0, Math.min(limit(), scrollY + dy))
    if (next === scrollY) return
    scrollY = next
    invalidate()
  }

  const surface = new CathodeSurface({
    mode: 'world',
    paint: (canvas, { dpr }) => {
      const ctx = canvas.getContext('2d')
      if (!ctx || !canvas.width) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = BG
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const L = layout()
      const [first, last] = visibleRange({ count: o.items.length, cols: L.cols, cellH: L.cellH, scrollY, viewH: content.height })
      const keep = new Set<string>()
      for (let i = first; i < last; i++) {
        const r = L.rects[i]
        const url = thumbUrl(o.items[i])
        keep.add(url)
        const onScreen = r.y + r.h > 0 && r.y < content.height
        if (!onScreen) {
          o.images.want(url) // a margin row: load it now, draw it once it scrolls in
          continue
        }
        ctx.fillStyle = CELL
        ctx.fillRect(r.x + GAP, r.y + GAP, r.w - GAP * 2, r.h - GAP * 2)
        const img = o.images.get(url)
        if (img) {
          const d = containRect(img.naturalWidth, img.naturalHeight, r, GAP + 2)
          ctx.drawImage(img, d.x, d.y, d.w, d.h)
        } else if (o.images.failed(url)) {
          ctx.fillStyle = DIM
          ctx.font = '600 16px ui-monospace, monospace'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText('×', r.x + r.w / 2, r.y + r.h / 2)
        } else {
          o.images.want(url)
        }
        if (i === hovered || i === selected) {
          ctx.strokeStyle = ACCENT
          ctx.lineWidth = i === selected ? 3 : 2
          ctx.strokeRect(r.x + GAP + 1, r.y + GAP + 1, r.w - GAP * 2 - 2, r.h - GAP * 2 - 2)
        }
      }
      o.images.evict(keep)

      // scroll bar
      const max = limit()
      if (max > 0) {
        const trackH = content.height - 8
        const h = Math.max(24, (trackH * content.height) / L.totalH)
        ctx.fillStyle = 'rgba(93,255,143,0.35)'
        ctx.fillRect(content.width - 5, 4 + ((trackH - h) * scrollY) / max, 3, h)
      }
    },
  })

  const content: WallContent = {
    surface,
    width: o.width,
    height: o.height,
    get hovered() {
      return hovered
    },
    get scrollY() {
      return scrollY
    },
    get cols() {
      return layout().cols
    },
    select(i) {
      selected = i
      if (i >= 0) {
        const L = layout()
        scrollY = scrollToCell(i, { cols: L.cols, cellH: L.cellH, viewH: content.height, scrollY, totalH: L.totalH })
      }
      invalidate()
    },
    attach: (fn) => {
      invalidate = fn
    },
    pointer(e) {
      switch (e.kind) {
        case 'move': {
          const i = e.x < 0 ? -1 : cellAt(layout().rects, e.x, e.y)
          if (i !== hovered) {
            hovered = i
            invalidate()
          }
          return i >= 0 ? 'pointer' : null
        }
        case 'leave':
          if (hovered !== -1) {
            hovered = -1
            invalidate()
          }
          return null
        case 'wheel':
          scrollBy(e.deltaY)
          return null
        case 'down':
          dragged = 0
          return null
        case 'drag':
          dragged += Math.abs(e.deltaX) + Math.abs(e.deltaY)
          scrollBy(-e.deltaY) // drag the sheet like a touch screen
          return null
        case 'click': {
          if (dragged > 6) return null // that was a scroll, not a click
          const i = cellAt(layout().rects, e.x, e.y)
          if (i >= 0) o.onOpen(i)
          return null
        }
        default:
          return null
      }
    },
    resize(w, h) {
      content.width = w
      content.height = h
      scrollY = Math.min(scrollY, limit())
      invalidate()
    },
    dispose: () => surface.dispose(),
  }
  return content
}

type ViewerContent = PanelContent & { show(item: VadliItem | null, index: number, count: number): void }

/** One photo, large: a stage panel's content. Paints the thumbnail at once, then the full image once it arrives. */
function viewerContent(o: { width: number; height: number; images: Images; onStep(d: number): void }): ViewerContent {
  let invalidate = () => {}
  let item: VadliItem | null = null
  let index = 0
  let count = 0

  // `full` is only readable as a texture where the host allows it; otherwise the thumbnail (or its same-origin copy) is all there is.
  const fullUrl = (i: VadliItem) => (i.corsFetch === false ? null : abs(i.full))

  const surface = new CathodeSurface({
    mode: 'world',
    paint: (canvas, { dpr }) => {
      const ctx = canvas.getContext('2d')
      if (!ctx || !canvas.width) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = BG
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      if (!item) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const f = fullUrl(item)
      const img = (f && o.images.get(f)) || o.images.get(thumbUrl(item))
      if (img) {
        const d = containRect(img.naturalWidth, img.naturalHeight, { x: 0, y: 0, w: content.width, h: content.height - 22 }, 8)
        ctx.drawImage(img, d.x, d.y, d.w, d.h)
      }
      ctx.fillStyle = ACCENT
      ctx.font = '600 12px ui-monospace, monospace'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(`${index + 1} / ${count}   ←  →  step   ·   esc  close`, 12, content.height - 11)
    },
  })

  const content: ViewerContent = {
    surface,
    width: o.width,
    height: o.height,
    show(next, i, n) {
      item = next
      index = i
      count = n
      if (next) {
        o.images.want(thumbUrl(next))
        const f = fullUrl(next)
        if (f) o.images.want(f)
      }
      invalidate()
    },
    attach: (fn) => {
      invalidate = fn
    },
    pointer(e) {
      if (e.kind === 'click' && e.x >= 0) {
        const third = content.width / 3
        if (e.x < third) o.onStep(-1)
        else if (e.x > third * 2) o.onStep(1)
        return null
      }
      return e.kind === 'move' && e.x >= 0 ? 'pointer' : null
    },
    resize(w, h) {
      content.width = w
      content.height = h
      invalidate()
    },
    dispose: () => surface.dispose(),
  }
  return content
}

export function createView3D(container: HTMLElement, opts: View3DOptions): View3D {
  const items = opts.items
  const curvature = opts.curvature ?? 8
  let current: number | null = null
  let before: StageCameraPose | null = null

  // an image arriving repaints both panels (the wall's cell, the viewer's photo)
  const repaints: (() => void)[] = []
  const images = createImages(() => repaints.forEach((fn) => fn()))

  const wall = wallContent({
    width: 1000,
    height: 620,
    items,
    images,
    minCellW: opts.minCellW ?? 150,
    onOpen: (i) => openIndex(i),
  })
  const viewer = viewerContent({ width: 900, height: 640, images, onStep: (d) => step(d) })
  for (const c of [wall, viewer]) {
    const attach = c.attach
    c.attach = (fn) => {
      repaints.push(fn)
      attach?.(fn)
    }
  }

  const stage = new CathodeStage3D({
    container,
    controls: (camera, el) => new OrbitControls(camera, el) as unknown as StageControls,
    cameraPosition: [0, 0, 3.3],
    background: 0x05080a,
    displayMenu: true,
    onPanelActivate: (id) => {
      const pose = stage.facingPose(id)
      if (pose) void stage.flyTo(pose)
    },
    onPanelControl: (id, control) => {
      if (id === 'viewer' && control === 'close') close()
      else if (control === 'minimize') stage.setPanelMinimized(id, !stage.panels.get(id)!.minimized)
    },
  })

  const look = { curvature, magnify: opts.magnify ?? true, scanlines: true, vignette: true }
  stage.addPanel({ id: 'wall', title: opts.title ?? 'Photos', content: wall, position: [0, 0, 0], look, controls: ['minimize'], resizable: true })
  stage.addPanel({ id: 'viewer', title: 'Viewer', content: viewer, position: [0.15, 0.05, 0.9], rotationY: -0.12, look: { ...look, magnify: false }, controls: ['close'], resizable: true, visible: false })

  function openIndex(i: number) {
    if (i < 0 || i >= items.length) return
    const first = current === null
    current = i
    viewer.show(items[i], i, items.length)
    wall.select(i)
    if (first) {
      before = stage.getCameraPose()
      stage.setPanelVisible('viewer', true)
    }
    const pose = stage.facingPose('viewer', { margin: 0.04 })
    if (pose) void stage.flyTo(pose)
  }
  function step(d: number) {
    if (current === null) return
    openIndex((current + d + items.length) % items.length)
  }
  function close() {
    if (current === null) return
    current = null
    viewer.show(null, 0, 0)
    wall.select(-1)
    stage.setPanelVisible('viewer', false)
    if (before) void stage.flyTo(before)
    before = null
  }

  const onKey = (e: KeyboardEvent) => {
    if (current === null) return
    if (e.key === 'Escape') close()
    else if (e.key === 'ArrowRight') step(1)
    else if (e.key === 'ArrowLeft') step(-1)
    else return
    e.preventDefault()
  }
  window.addEventListener('keydown', onKey)

  return {
    stage,
    open: (id) => openIndex(items.findIndex((x) => x.id === id)),
    close,
    get current() {
      return current === null ? null : items[current].id
    },
    dispose() {
      window.removeEventListener('keydown', onKey)
      stage.dispose()
      images.clear()
    },
  }
}
