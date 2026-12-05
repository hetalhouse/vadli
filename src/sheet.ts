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
  /** Position in the stack, back (0) to front. */
  z?: number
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
  items: Record<string, { l: number; t: number; w: number; h: number; z?: number }>
  deleted: string[]
}

export function toSaved(placements: Placement[], deleted: Iterable<string>, width: number): SavedSheet {
  const items: SavedSheet['items'] = {}
  for (const p of placements) items[p.id] = { l: round(p.left), t: round(p.top), w: round(p.width), h: round(p.height), ...(p.z === undefined ? {} : { z: p.z }) }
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
    if (s) placed.push({ id: p.id, left: s.l * f, top: s.t * f, width: s.w * f, height: s.h * f, z: s.z })
    else fresh.push(p)
  }
  // back to front as it was saved (a save with no stacking keeps the plain order); stable for ties
  placed.sort((a, b) => (a.z ?? -1) - (b.z ?? -1))
  for (const p of placed) delete p.z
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
  /** The visitor tapped a photo's pick circle (or, in pick mode, the photo): toggle it as a pick. */
  onPick(id: string): void
  /** Photos were just deleted from the sheet (so a pick on them has nothing left to show). */
  onDelete?(ids: string[]): void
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
  /** Remove the selected photos from the sheet (not from Drive; the owner is told, so it can drop their picks). */
  deleteActive(): void
  /** Grow / shrink the selection (a factor like 1.2 or 0.85). */
  scaleActive(factor: number): void
  clearActive(): void
  /** Put the selected photos back at their own spot in the grid, at their original size. */
  restoreActive(): void
  /** Has this photo been moved or resized away from its grid spot? */
  isEdited(id: string): boolean
  /** How many photos have been moved, resized or removed. */
  readonly edited: number
  /** Back to the plain grid with every photo. */
  reset(): void
  /** Redraw the "picked" outlines and circles. */
  refreshPicks(): void
  /** Pick mode: a tap anywhere on a photo toggles its pick (nothing is selected for editing or dragged). */
  setPickMode(on: boolean): void
  /** The container changed size. */
  resize(): void
  /** Where everything is now (also for tests). */
  info(): { id: string; left: number; top: number; width: number; height: number; z: number; loaded: boolean; active: boolean }[]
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
  /** Each photo's own spot in the plain grid, at the width it was laid out for. */
  const base = new Map<string, Placement>()
  let baseW = 1
  let scroll = 0
  let destroyed = false
  let pickMode = false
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
  const stack = () => canvas.getObjects()
  /** Everything on the sheet, with where each sits in the stack (so it can be saved). */
  const allPlacements = () => {
    const order = stack()
    return [...objs.values()].map((img) => ({ ...placementOf(img), z: order.indexOf(img) }))
  }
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
      selectable: !pickMode,
      hoverCursor: pickMode ? 'pointer' : 'move',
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
    base.clear()
    for (const p of grid.placements) base.set(p.id, p)
    baseW = W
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

  // ---- what has been changed, and putting it back
  /** The photo's grid spot at the sheet's current width. */
  const baseNow = (id: string): Placement | undefined => {
    const b = base.get(id)
    const f = W / baseW
    return b && { id, left: b.left * f, top: b.top * f, width: b.width * f, height: b.height * f }
  }
  const differs = (img: FabricImage) => {
    const b = baseNow(idOf(img))
    if (!b) return false
    const p = placementOf(img)
    return Math.abs(p.left - b.left) > 1 || Math.abs(p.top - b.top) > 1 || Math.abs(p.width / b.width - 1) > 0.01 || Math.abs(p.height / b.height - 1) > 0.01
  }

  // ---- remembering
  function saveNow() {
    if (!o.storageKey) return
    try {
      localStorage.setItem(o.storageKey, JSON.stringify(toSaved(allPlacements(), deleted, W)))
    } catch {
      /* storage blocked or full: the layout just isn't remembered */
    }
  }
  function saveSoon() {
    if (!o.storageKey) return
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      saveTimer = 0
      saveNow()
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
    // The photo you are working on goes in front of all the others, and stays there when you let go.
    if (a) {
      canvas.bringObjectToFront(a)
      saveSoon()
    }
    syncLocks()
    o.onActive(activeIds())
  }
  canvas.on('selection:created', onSelection)
  canvas.on('selection:updated', onSelection)
  canvas.on('selection:cleared', () => {
    syncLocks()
    o.onActive([])
  })

  // ---- pick circles: drawn on every photo, tapped to pick it (the old ✓ badge, now on the canvas)
  const BADGE = o.touch ? 22 : 18
  const BADGE_PAD = 8 // from the photo's top-left corner
  const badgeCentre = (p: Placement) => ({ x: p.left + BADGE_PAD + BADGE / 2, y: p.top + BADGE_PAD + BADGE / 2 })
  const topPhotoAt = (pt: { x: number; y: number }) => {
    const order = stack()
    for (let i = order.length - 1; i >= 0; i--) {
      const img = order[i] as FabricImage
      if (!idOf(img)) continue
      const p = placementOf(img)
      if (pt.x >= p.left && pt.x <= p.left + p.width && pt.y >= p.top && pt.y <= p.top + p.height) return { img, p }
    }
    return null
  }
  /** Which photo would a tap here pick? In pick mode the photo itself; otherwise only its pick circle (when it is the front-most thing there). */
  function pickTargetAt(e: PointerEvent): string | null {
    const r = canvas.upperCanvasEl.getBoundingClientRect()
    const pt = { x: e.clientX - r.left, y: e.clientY - r.top + scroll }
    const hit = topPhotoAt(pt)
    if (!hit) return null
    if (pickMode) return idOf(hit.img)
    const c = badgeCentre(hit.p)
    const reach = BADGE / 2 + (o.touch ? 10 : 4)
    return Math.abs(pt.x - c.x) <= reach && Math.abs(pt.y - c.y) <= reach ? idOf(hit.img) : null
  }
  canvas.on('after:render', ({ ctx }) => {
    const order = stack()
    const rs = canvas.getRetinaScaling()
    ctx.save()
    ctx.setTransform(rs, 0, 0, rs, 0, 0) // plain screen pixels
    for (let i = 0; i < order.length; i++) {
      const img = order[i] as FabricImage
      const id = idOf(img)
      if (!id) continue
      const p = placementOf(img)
      const sy = p.top - scroll
      if (sy > H || sy + p.height < 0) continue
      if (p.width < BADGE * 2.2 || p.height < BADGE * 2.2) continue // too small to carry one
      const c = badgeCentre(p)
      // not through a photo that is in front of this one
      let hidden = false
      for (let j = i + 1; j < order.length && !hidden; j++) {
        const q = placementOf(order[j] as FabricImage)
        hidden = c.x >= q.left && c.x <= q.left + q.width && c.y >= q.top && c.y <= q.top + q.height
      }
      if (hidden) continue
      const x = c.x
      const y = c.y - scroll
      const picked = o.isPicked(id)
      ctx.beginPath()
      ctx.arc(x, y, BADGE / 2, 0, Math.PI * 2)
      ctx.fillStyle = picked ? o.accent : 'rgba(0,0,0,0.45)'
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = picked ? o.accent : 'rgba(255,255,255,0.85)'
      ctx.stroke()
      if (picked) {
        ctx.beginPath()
        ctx.moveTo(x - BADGE * 0.22, y + BADGE * 0.02)
        ctx.lineTo(x - BADGE * 0.05, y + BADGE * 0.2)
        ctx.lineTo(x + BADGE * 0.25, y - BADGE * 0.16)
        ctx.lineWidth = 2.2
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.strokeStyle = '#0b0d12'
        ctx.stroke()
      }
    }
    ctx.restore()
  })
  // A press on a pick circle (or on any photo in pick mode) is a pick, not a drag or a selection. fabric decides what was
  // pressed before it tells us, so this listens on the canvas element in the capture phase, ahead of fabric's own: for that
  // one gesture the photos are hidden from fabric, and on release (if the pointer stayed put) the pick is toggled.
  let pressed: { id: string; x: number; y: number; pointer: number } | null = null
  let swiped = false
  const endPress = () => {
    // fabric acts on the release just after this: give it time to finish with hit-testing switched off
    setTimeout(() => {
      if (pressed) return // a new press already began
      canvas.skipTargetFind = false
      canvas.selection = !o.touch && !pickMode
    }, 60)
  }
  const onPressDown = (e: PointerEvent) => {
    swiped = false
    pressed = null // anything left over from a press whose release never arrived
    const id = pickTargetAt(e)
    if (!id) {
      canvas.skipTargetFind = false
      canvas.selection = !o.touch && !pickMode
      return
    }
    pressed = { id, x: e.clientX, y: e.clientY, pointer: e.pointerId }
    canvas.skipTargetFind = true
    canvas.selection = false
    try {
      canvas.upperCanvasEl.setPointerCapture(e.pointerId) // the release must come back here even if it ends over something else
    } catch {
      /* not capturable (rare): the next press clears the state anyway */
    }
  }
  const onPressUp = (e: PointerEvent) => {
    if (!pressed || e.pointerId !== pressed.pointer) return
    const was = pressed
    pressed = null
    if (!swiped && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 10) o.onPick(was.id)
    endPress()
  }
  const onPressCancel = () => {
    pressed = null
    endPress()
  }
  canvas.upperCanvasEl.addEventListener('pointerdown', onPressDown, { capture: true })
  canvas.upperCanvasEl.addEventListener('pointerup', onPressUp, { capture: true })
  canvas.upperCanvasEl.addEventListener('pointercancel', onPressCancel, { capture: true })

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
    swiped = true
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
      const gone: string[] = []
      for (const img of act) {
        const id = idOf(img)
        gone.push(id)
        canvas.remove(img)
        objs.delete(id)
        loaded.delete(id)
        loading.delete(id)
        deleted.add(id)
      }
      canvas.requestRenderAll()
      setScroll(scroll, true)
      o.onDelete?.(gone)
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
    restoreActive() {
      const act = canvas.getActiveObjects() as FabricImage[]
      if (!act.length) return
      canvas.discardActiveObject() // out of the group first: inside it, positions are relative to the group
      for (const img of act) {
        const b = baseNow(idOf(img))
        if (!b) continue
        img.set({ left: b.left, top: b.top, scaleX: b.width / img.width, scaleY: b.height / img.height })
        img.setCoords()
      }
      // keep them selected, so you see where they went
      canvas.setActiveObject(act.length === 1 ? act[0] : new fabric.ActiveSelection(act, { canvas }))
      canvas.requestRenderAll()
      setScroll(scroll, true)
      changed()
    },
    isEdited(id: string) {
      const img = objs.get(id)
      return !!img && differs(img)
    },
    get edited() {
      let n = deleted.size
      for (const img of objs.values()) if (differs(img)) n++
      return n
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
    setPickMode(on: boolean) {
      pickMode = on
      canvas.discardActiveObject()
      canvas.selection = !on && !o.touch
      for (const img of objs.values()) img.set({ selectable: !on, hoverCursor: on ? 'pointer' : 'move' })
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
      const order = stack()
      return [...objs.values()].map((img) => {
        const p = placementOf(img)
        return { ...p, z: order.indexOf(img), loaded: loaded.has(p.id), active: act.has(p.id) }
      })
    },
    get scrollY() {
      return scroll
    },
    setScroll(y: number) {
      setScroll(y)
    },
    destroy() {
      // leaving the sheet (to another view) within the save delay must not lose what was just done
      if (saveTimer && !destroyed) saveNow()
      destroyed = true
      clearTimeout(saveTimer)
      cancelAnimationFrame(loadRaf)
      cancelAnimationFrame(edgeRaf)
      host.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
      upper.removeEventListener('pointerdown', onDown)
      upper.removeEventListener('pointerdown', onPressDown, { capture: true })
      upper.removeEventListener('pointerup', onPressUp, { capture: true })
      upper.removeEventListener('pointercancel', onPressCancel, { capture: true })
      upper.removeEventListener('pointermove', onMove)
      upper.removeEventListener('pointerup', onUp)
      upper.removeEventListener('pointercancel', onUp)
      void canvas.dispose()
      host.replaceChildren()
    },
  }
  return api
}
