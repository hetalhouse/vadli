/**
 * The 3D contact sheet's geometry as pure functions (no three.js, no cathode): the grid for a canvas of a given
 * size, the cell under a point, how far it can scroll, which cells are worth loading. Every coordinate is LOGICAL
 * px, like cathode's own candle wall, so a stage panel can hand its pointer positions straight in.
 */

export interface WallRect {
  x: number
  y: number
  w: number
  h: number
}

export interface WallLayout {
  rects: WallRect[]
  cols: number
  cellW: number
  cellH: number
  /** height of the whole grid, scrolled or not */
  totalH: number
}

export interface LayoutOptions {
  count: number
  /** canvas width */
  width: number
  /** cells are at least this wide; more room means more columns */
  minCellW: number
  /** cell height / cell width */
  aspect: number
  scrollY: number
}

export function layoutPhotoWall(o: LayoutOptions): WallLayout {
  const cols = Math.max(1, Math.floor(o.width / o.minCellW))
  const cellW = Math.floor(o.width / cols)
  const cellH = Math.max(1, Math.round(cellW * o.aspect))
  const rects = Array.from({ length: o.count }, (_, i) => ({
    x: (i % cols) * cellW,
    y: Math.floor(i / cols) * cellH - o.scrollY,
    w: cellW,
    h: cellH,
  }))
  return { rects, cols, cellW, cellH, totalH: Math.ceil(o.count / cols) * cellH }
}

/** Index of the cell containing (x, y), or -1 (outside the grid, or in the empty tail of the last row). */
export function cellAt(rects: WallRect[], x: number, y: number): number {
  if (x < 0 || y < 0) return -1
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i
  }
  return -1
}

/** The furthest the grid can scroll for a viewport `viewH` tall (0 when it all fits). */
export function maxScroll(totalH: number, viewH: number): number {
  return Math.max(0, totalH - viewH)
}

/**
 * The cells to have loaded: those on screen plus `marginRows` rows either side, so a scroll doesn't show empty cells.
 * Returns [first, last) as indices into the item list.
 */
export function visibleRange(o: { count: number; cols: number; cellH: number; scrollY: number; viewH: number; marginRows?: number }): [number, number] {
  const m = o.marginRows ?? 1
  const firstRow = Math.max(0, Math.floor(o.scrollY / o.cellH) - m)
  const lastRow = Math.ceil((o.scrollY + o.viewH) / o.cellH) + m
  return [Math.min(o.count, firstRow * o.cols), Math.min(o.count, lastRow * o.cols)]
}

/** The largest rectangle with the image's aspect ratio that fits inside `box` (less `pad` each side), centred: object-fit: contain. */
export function containRect(iw: number, ih: number, box: WallRect, pad = 0): WallRect {
  const bw = Math.max(1, box.w - pad * 2)
  const bh = Math.max(1, box.h - pad * 2)
  const s = Math.min(bw / iw, bh / ih)
  const w = iw * s
  const h = ih * s
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

/** The scroll position that brings cell `index` fully into view with the least movement (unchanged if it already is). */
export function scrollToCell(index: number, o: { cols: number; cellH: number; viewH: number; scrollY: number; totalH: number }): number {
  const top = Math.floor(index / o.cols) * o.cellH
  const bottom = top + o.cellH
  let y = o.scrollY
  if (top < y) y = top
  else if (bottom > y + o.viewH) y = bottom - o.viewH
  return Math.max(0, Math.min(maxScroll(o.totalH, o.viewH), y))
}
