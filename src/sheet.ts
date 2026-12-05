// The contact sheet editor: every photo on a fabric.js canvas, lined up in a grid, which the visitor can move,
// resize, delete and put back (Reset). fabric is loaded only when the sheet is first opened (it is ~90 KB gzipped).
//
// Two layers: pure helpers (layout, saving; unit-tested without a browser) and the editor itself.

import type { Canvas, FabricImage } from 'fabric'

export interface SheetPhoto {
  id: string
  /** Natural size; only the aspect ratio is used. */
  width: number
  height: number
}

/** Where a photo sits on the sheet, in canvas pixels. */
export interface Placement {
  id: string
  left: number
  top: number
  width: number
  height: number
}

const GAP = 10
const PAD = 12

/** Columns and square cell size for a sheet `width` px wide, aiming for cells of about `target` px. */
export function sheetGrid(width: number, target: number, gap = GAP, pad = PAD): { cols: number; cell: number } {
  const cols = Math.max(2, Math.floor((width - pad * 2 + gap) / (target + gap)))
  return { cols, cell: Math.floor((width - pad * 2 - gap * (cols - 1)) / cols) }
}

/** Lined-up grid: each photo fits whole (never cropped) inside its square cell, centred in it. */
export function gridPlacements(photos: SheetPhoto[], width: number, target: number, gap = GAP, pad = PAD): { placements: Placement[]; cell: number; height: number } {
  const { cols, cell } = sheetGrid(width, target, gap, pad)
  const placements = photos.map((p, i) => {
    const x = pad + (i % cols) * (cell + gap)
    const y = pad + Math.floor(i / cols) * (cell + gap)
    const s = Math.min(cell / p.width, cell / p.height)
    const w = p.width * s
    const h = p.height * s
    return { id: p.id, left: x + (cell - w) / 2, top: y + (cell - h) / 2, width: w, height: h }
  })
  const rows = Math.ceil(photos.length / cols)
  return { placements, cell, height: pad * 2 + rows * cell + Math.max(0, rows - 1) * gap }
}

/** How tall the sheet's content is: the lowest edge of any photo, plus a margin. */
export function contentHeight(placements: Placement[], pad = PAD): number {
  return placements.reduce((m, p) => Math.max(m, p.top + p.height), 0) + pad
}

/** Keep a scroll offset inside the content. */
export function clampScroll(y: number, content: number, view: number): number {
  return Math.max(0, Math.min(y, Math.max(0, content - view)))
}

/** What is remembered between visits: where each photo is (relative to the width it was saved at) and which were removed. */
export interface SavedSheet {
  v: 1
  width: number
  items: Record<string, { l: number; t: number; w: number; h: number }>
  deleted: string[]
}

export function toSaved(placements: Placement[], deleted: Iterable<string>, width: number): SavedSheet {
  const items: SavedSheet['items'] = {}
  for (const p of placements) items[p.id] = { l: round(p.left), t: round(p.top), w: round(p.width), h: round(p.height) }
  return { v: 1, width, items, deleted: [...deleted] }
}

const round = (n: number) => Math.round(n * 10) / 10

/**
 * Lay the photos out as they were saved. A width change scales everything in proportion; photos that weren't
 * there when it was saved (added to Drive since) are set out in their normal grid order just below the rest;
 * photos that no longer exist are forgotten.
 */
export function fromSaved(base: Placement[], saved: SavedSheet | null, width: number, gap = GAP): { placements: Placement[]; deleted: Set<string> } {
  if (!saved || saved.v !== 1 || !saved.width) return { placements: base, deleted: new Set() }
  const f = width / saved.width
  const ids = new Set(base.map((p) => p.id))
  const deleted = new Set(saved.deleted.filter((id) => ids.has(id)))
  const placed: Placement[] = []
  const fresh: Placement[] = []
  for (const p of base) {
    if (deleted.has(p.id)) continue
    const s = saved.items[p.id]
    if (s) placed.push({ id: p.id, left: s.l * f, top: s.t * f, width: s.w * f, height: s.h * f })
    else fresh.push(p)
  }
  if (fresh.length) {
    const bottom = placed.reduce((m, p) => Math.max(m, p.top + p.height), 0)
    const top = fresh.reduce((m, p) => Math.min(m, p.top), Infinity)
    const shift = bottom + gap - top
    for (const p of fresh) placed.push({ ...p, top: p.top + shift })
  }
  return { placements: placed, deleted }
}

// ---------------------------------------------------------------------------------------------------------------

export interface SheetEditorOptions {
  /** Aimed-for size of a grid cell in px (already scaled for the screen). */
  cell: number
  accent: string
  /** Touch device: swiping scrolls, a tap selects a photo, and only a selected photo can be dragged. */
  touch: boolean
  /**
   * Fetch a photo's picture. `px` is how big it is shown (to pick a sharp-enough thumbnail); `needed()` turns false
   * once it has scrolled far away, so a throttle-safe queue can skip it. Resolve null to decline.
   */
  loadImage(id: string, px: number, needed: () => boolean): Promise<HTMLImageElement | null>
  /** localStorage key to remember the layout under; null for none. */
  storageKey?: string | null
  isPicked(id: string): boolean
  /** The ids selected for editing changed. */
  onActive(ids: string[]): void
  /** Double-click / double-tap: open this photo big. */
  onOpen(id: string): void
  /** Layout changed (moved, resized, deleted, reset). */
  onChange(): void
  /** Most pictures kept in memory at once; the farthest are released. Default 120. */
  maxLoaded?: number
}

export interface SheetEditor {
  /** Ids on the sheet / removed from it. */
  readonly shown: number
  readonly removed: number
  activeIds(): string[]
  /** Remove the selected photos from the sheet (not from Drive, not from picks). */
  deleteActive(): void
  /** Grow / shrink the selection (a factor like 1.2 or 0.85). */
  scaleActive(factor: number): void
  clearActive(): void
  /** Back to the plain grid with every photo. */
  reset(): void
  /** Redraw the "picked" outlines. */
  refreshPicks(): void
  /** The container changed size. */
  resize(): void
  /** Where everything is now (also for tests). */
  info(): { id: string; left: number; top: number; width: number; height: number; loaded: boolean; active: boolean }[]
  readonly scrollY: number
  setScroll(y: number): void
  destroy(): void
}

const MARGIN = 500 // load pictures this far outside the visible area

export async function createSheetEditor(host: HTMLElement, photos: SheetPhoto[], o: SheetEditorOptions): Promise<SheetEditor> {
  const fabric = await import('fabric')
  const { Canvas: FabricCanvas, FabricImage: FImage, util } = fabric
  const maxLoaded = o.maxLoaded ?? 120

  host.replaceChildren()
  const el = document.createElement('canvas')
  host.append(el)
  let W = Math.max(1, host.clientWidth)
  let H = Math.max(1, host.clientHeight)
  const canvas: Canvas = new FabricCanvas(el, {
    width: W,
    height: H,
    selection: !o.touch, // drag-a-box to select several (mouse); on a phone a swipe scrolls instead
    preserveObjectStacking: true,
    allowTouchScrolling: false, // we scroll ourselves: the canvas is only ever one screen tall
    renderOnAddRemove: false,
    uniformScaling: true,
    stopContextMenu: true,
    fireRightClick: false,
  })
  // ours, not fabric's: the page behind shows through
  canvas.backgroundColor = ''

  const placeholder = document.createElement('canvas')
  placeholder.width = placeholder.height = 8
  const pc = placeholder.getContext('2d')!
  pc.fillStyle = '#1c2230'
  pc.fillRect(0, 0, 8, 8)

  const objs = new Map<string, FabricImage>()
  const loaded = new Set<string>()
  const loading = new Set<string>()
  let deleted = new Set<string>()
  let scroll = 0
  let destroyed = false
  let saveTimer = 0
  let loadRaf = 0
  const idOf = (img: FabricImage) => (img as unknown as { vid: string }).vid

  // ---- geometry helpers (objects inside a multi-selection have group-relative coordinates, so go via the matrix)
  function placementOf(img: FabricImage): Placement {
    const d = util.qrDecompose(img.calcTransformMatrix())
    const w = img.width * d.scaleX
    const h = img.height * d.scaleY
    // fabric's box includes the pick outline, so the picture's own edge sits half an outline inside the object's left/top
    const sw = img.strokeWidth || 0
    return { id: idOf(img), left: d.translateX - (w + sw) / 2, top: d.translateY - (h + sw) / 2, width: w, height: h }
  }
  const allPlacements = () => [...objs.values()].map(placementOf)
  const content = () => contentHeight(allPlacements())

  function setScroll(y: number, quiet = false) {
    const next = clampScroll(y, content(), H)
    if (next === scroll && !quiet) return
    scroll = next
    canvas.setViewportTransform([1, 0, 0, 1, 0, -scroll])
    canvas.requestRenderAll()
    scheduleLoad()
  }

  // ---- pictures: loaded only near the visible area, the farthest released
  const near = (img: FabricImage, margin: number) => {
    const top = img.top
    return top + img.getScaledHeight() > scroll - margin && top < scroll + H + margin
  }
  function swapElement(img: FabricImage, el: HTMLImageElement | HTMLCanvasElement) {
    // the picture's own size on the sheet (getScaledWidth() would include the pick outline, growing it on every swap)
    const dw = img.width * img.scaleX
    const dh = img.height * img.scaleY
    img.setElement(el as HTMLImageElement)
    img.set({ scaleX: dw / img.width, scaleY: dh / img.height })
    img.setCoords()
  }
  function scheduleLoad() {
    if (loadRaf || destroyed) return
    loadRaf = requestAnimationFrame(() => {
      loadRaf = 0
      loadVisible()
    })
  }
  function loadVisible() {
    if (destroyed) return
    for (const [id, img] of objs) {
      if (loaded.has(id) || loading.has(id) || !near(img, MARGIN)) continue
      loading.add(id)
      o.loadImage(id, Math.max(img.width * img.scaleX, img.height * img.scaleY), () => !destroyed && objs.get(id) === img && near(img, MARGIN * 2))
        .then((el) => {
          loading.delete(id)
          if (destroyed || !el || objs.get(id) !== img) return
          swapElement(img, el)
          loaded.add(id)
          evict()
          canvas.requestRenderAll()
        })
        .catch(() => loading.delete(id))
    }
  }
  function evict() {
    if (loaded.size <= maxLoaded) return
    const mid = scroll + H / 2
    const far = [...loaded]
      .map((id) => ({ id, d: Math.abs((objs.get(id)?.top ?? 0) - mid) }))
      .sort((a, b) => b.d - a.d)
    for (const { id } of far) {
      if (loaded.size <= maxLoaded) break
      const img = objs.get(id)
      if (img && !near(img, H)) {
        swapElement(img, placeholder)
        loaded.delete(id)
      } else if (!img) loaded.delete(id)
    }
  }

  // ---- building the sheet
  function configure(img: FabricImage, touch: boolean) {
    img.set({
      lockRotation: true,
      transparentCorners: false,
      cornerColor: o.accent,
      cornerStrokeColor: '#ffffff',
      cornerSize: touch ? 18 : 11,
      touchCornerSize: 30,
      borderColor: o.accent,
      borderScaleFactor: 2,
      strokeUniform: true,
      activeOn: touch ? 'up' : 'down', // touch: a swipe must scroll, not select what it started on
      lockMovementX: touch,
      lockMovementY: touch,
    })
    img.setControlsVisibility({ ml: false, mt: false, mr: false, mb: false, mtr: false }) // corners only: keeps the aspect ratio
  }

  function addPhoto(p: Placement) {
    const img = new FImage(placeholder, { left: p.left, top: p.top, originX: 'left', originY: 'top' })
    img.set({ scaleX: p.width / img.width, scaleY: p.height / img.height })
    ;(img as unknown as { vid: string }).vid = p.id
    configure(img, o.touch)
    objs.set(p.id, img)
    canvas.add(img)
    paintPick(img)
  }

  function paintPick(img: FabricImage) {
    const picked = o.isPicked(idOf(img))
    img.set({ stroke: picked ? o.accent : '', strokeWidth: picked ? 4 : 0 })
  }

  function clearAll() {
    for (const img of objs.values()) canvas.remove(img)
    objs.clear()
    loaded.clear()
    loading.clear()
  }

  function build(useSaved: boolean) {
    const grid = gridPlacements(photos, W, o.cell)
    let placements = grid.placements
    deleted = new Set()
    if (useSaved && o.storageKey) {
      try {
        const raw = localStorage.getItem(o.storageKey)
        const r = fromSaved(placements, raw ? (JSON.parse(raw) as SavedSheet) : null, W)
        placements = r.placements
        deleted = r.deleted
      } catch {
        /* unreadable save: start from the plain grid */
      }
    }
    clearAll()
    for (const p of placements) addPhoto(p)
    scroll = 0
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0])
    canvas.requestRenderAll()
    scheduleLoad()
  }

  // ---- remembering
  function saveSoon() {
    if (!o.storageKey) return
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(o.storageKey!, JSON.stringify(toSaved(allPlacements(), deleted, W)))
      } catch {
        /* storage blocked or full: the layout just isn't remembered */
      }
    }, 300)
  }
  function changed() {
    saveSoon()
    scheduleLoad()
    o.onChange()
  }

  // ---- selection (and, on touch, "only the selected photo can be dragged")
  const activeIds = () => canvas.getActiveObjects().map((x) => idOf(x as FabricImage))
  let unlocked: FabricImage[] = []
  function syncLocks() {
    if (!o.touch) return
    for (const img of unlocked) img.set({ lockMovementX: true, lockMovementY: true })
    unlocked = canvas.getActiveObjects() as FabricImage[]
    for (const img of unlocked) img.set({ lockMovementX: false, lockMovementY: false })
    const a = canvas.getActiveObject()
    if (a && !(a as unknown as { vid?: string }).vid) a.set({ lockMovementX: false, lockMovementY: false })
  }
  function onSelection() {
    const a = canvas.getActiveObject()
    a?.setControlsVisibility({ ml: false, mt: false, mr: false, mb: false, mtr: false })
    a?.set({ lockRotation: true, borderColor: o.accent, cornerColor: o.accent, transparentCorners: false, cornerSize: o.touch ? 18 : 11, touchCornerSize: 30 })
    syncLocks()
    o.onActive(activeIds())
  }
  canvas.on('selection:created', onSelection)
  canvas.on('selection:updated', onSelection)
  canvas.on('selection:cleared', () => {
    syncLocks()
    o.onActive([])
  })

  // ---- moving and resizing
  let edge = 0 // -1 / 0 / 1: dragging a photo against the top / bottom edge scrolls the sheet
  let edgeRaf = 0
  function edgeLoop() {
    edgeRaf = 0
    const a = canvas.getActiveObject()
    if (!edge || !a) return
    const before = scroll
    setScroll(scroll + edge * 14)
    const moved = scroll - before
    if (moved) {
      a.set({ top: a.top + moved }) // keep it under the finger / pointer while the sheet scrolls under it
      a.setCoords()
    }
    edgeRaf = requestAnimationFrame(edgeLoop)
  }
  canvas.on('object:moving', (e) => {
    const y = canvas.getViewportPoint(e.e).y
    edge = y < 44 ? -1 : y > H - 44 ? 1 : 0
    if (edge && !edgeRaf) edgeRaf = requestAnimationFrame(edgeLoop)
  })
  canvas.on('mouse:up', () => {
    edge = 0
  })
  canvas.on('object:modified', () => {
    // keep photos from being dragged off the left edge or above the top
    for (const img of canvas.getActiveObjects()) {
      const p = placementOf(img as FabricImage)
      if (canvas.getActiveObject() === img) {
        if (p.left < 0) img.set({ left: img.left - p.left })
        if (p.top < 0) img.set({ top: img.top - p.top })
      }
    }
    setScroll(scroll, true)
    changed()
  })

  // ---- scrolling: wheel, keys, and on touch a drag that starts on anything but the selected photo
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    setScroll(scroll + e.deltaY * (e.deltaMode === 1 ? 16 : 1))
  }
  host.addEventListener('wheel', onWheel, { passive: false })

  let pan: { y: number; start: number; moved: boolean; before: unknown } | null = null
  const upper = canvas.upperCanvasEl
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') pan = { y: e.clientY, start: scroll, moved: false, before: canvas.getActiveObject() }
  }
  const onMove = (e: PointerEvent) => {
    if (!pan || e.pointerType !== 'touch') return
    const dy = e.clientY - pan.y
    if (!pan.moved && Math.abs(dy) < 8) return
    const tr = (canvas as unknown as { _currentTransform?: { target: unknown } })._currentTransform
    if (tr && tr.target === canvas.getActiveObject()) return // fabric is dragging / resizing the selected photo
    pan.moved = true
    canvas.skipTargetFind = true // a swipe is a scroll: fabric must not pick whatever the finger lifts over
    setScroll(pan.start - dy)
  }
  const onUp = () => {
    const ended = pan
    pan = null
    if (!ended?.moved) return
    lastPanEnd = Date.now()
    // fabric acts on touchend, which comes just after this pointerup: keep it from finding a target until it has
    // finished, then switch hit-testing back on (and undo a selection if one slipped through).
    setTimeout(() => {
      canvas.skipTargetFind = false
      if (destroyed) return
      if (canvas.getActiveObject() !== ended.before) canvas.discardActiveObject()
      canvas.requestRenderAll()
    }, 60)
  }
  let lastPanEnd = 0
  upper.addEventListener('pointerdown', onDown)
  upper.addEventListener('pointermove', onMove)
  upper.addEventListener('pointerup', onUp)
  upper.addEventListener('pointercancel', onUp)

  // ---- opening a photo: double-click, or double-tap
  let lastTap = { id: '', t: 0 }
  canvas.on('mouse:dblclick', (e) => {
    const t = e.target as FabricImage | undefined
    if (t && idOf(t)) o.onOpen(idOf(t))
  })
  canvas.on('mouse:up', (e) => {
    if (!o.touch) return
    const t = e.target as FabricImage | undefined
    if (!t || !idOf(t) || Date.now() - lastPanEnd < 200) return
    const now = Date.now()
    if (lastTap.id === idOf(t) && now - lastTap.t < 380) {
      lastTap = { id: '', t: 0 }
      o.onOpen(idOf(t))
    } else lastTap = { id: idOf(t), t: now }
  })

  // ---- keys (only while nothing in the page is being typed into)
  const onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || destroyed) return
    if ((e.key === 'Delete' || e.key === 'Backspace') && canvas.getActiveObjects().length) {
      e.preventDefault()
      api.deleteActive()
    } else if (e.key === 'PageDown') setScroll(scroll + H * 0.9)
    else if (e.key === 'PageUp') setScroll(scroll - H * 0.9)
    else if (e.key === 'Home') setScroll(0)
    else if (e.key === 'End') setScroll(Infinity)
  }
  window.addEventListener('keydown', onKey)

  build(true)

  const api: SheetEditor = {
    get shown() {
      return objs.size
    },
    get removed() {
      return deleted.size
    },
    activeIds,
    deleteActive() {
      const act = canvas.getActiveObjects() as FabricImage[]
      if (!act.length) return
      canvas.discardActiveObject()
      for (const img of act) {
        const id = idOf(img)
        canvas.remove(img)
        objs.delete(id)
        loaded.delete(id)
        loading.delete(id)
        deleted.add(id)
      }
      canvas.requestRenderAll()
      setScroll(scroll, true)
      changed()
    },
    scaleActive(factor) {
      const a = canvas.getActiveObject()
      if (!a) return
      const c = a.getCenterPoint()
      const limit = (s: number) => Math.min(Math.max(s, 0.05), 40)
      a.set({ scaleX: limit(a.scaleX * factor), scaleY: limit(a.scaleY * factor) })
      a.setPositionByOrigin(c, 'center', 'center')
      a.setCoords()
      canvas.requestRenderAll()
      changed()
    },
    clearActive() {
      canvas.discardActiveObject()
      canvas.requestRenderAll()
    },
    reset() {
      canvas.discardActiveObject()
      if (o.storageKey) {
        try {
          localStorage.removeItem(o.storageKey)
        } catch {
          /* ignore */
        }
      }
      clearTimeout(saveTimer)
      build(false)
      o.onChange()
    },
    refreshPicks() {
      for (const img of objs.values()) paintPick(img)
      canvas.requestRenderAll()
    },
    resize() {
      const nw = Math.max(1, host.clientWidth)
      const nh = Math.max(1, host.clientHeight)
      if (nw === W && nh === H) return
      const r = nw / W
      canvas.discardActiveObject()
      if (r !== 1) {
        for (const img of objs.values()) {
          // everything keeps its place and size relative to the sheet's width
          img.set({ left: img.left * r, top: img.top * r, scaleX: img.scaleX * r, scaleY: img.scaleY * r })
          img.setCoords()
        }
      }
      W = nw
      H = nh
      canvas.setDimensions({ width: W, height: H })
      setScroll(scroll * r, true)
      changed()
    },
    info() {
      const act = new Set(activeIds())
      return [...objs.values()].map((img) => {
        const p = placementOf(img)
        return { ...p, loaded: loaded.has(p.id), active: act.has(p.id) }
      })
    },
    get scrollY() {
      return scroll
    },
    setScroll(y: number) {
      setScroll(y)
    },
    destroy() {
      destroyed = true
      clearTimeout(saveTimer)
      cancelAnimationFrame(loadRaf)
      cancelAnimationFrame(edgeRaf)
      host.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
      upper.removeEventListener('pointerdown', onDown)
      upper.removeEventListener('pointermove', onMove)
      upper.removeEventListener('pointerup', onUp)
      upper.removeEventListener('pointercancel', onUp)
      void canvas.dispose()
      host.replaceChildren()
    },
  }
  return api
}
