import { describe, expect, it } from 'vitest'
import { cellAt, containRect, layoutPhotoWall, maxScroll, scrollToCell, visibleRange } from '../src/photowall'

const base = { count: 10, width: 600, minCellW: 150, aspect: 0.75, scrollY: 0 }

describe('layoutPhotoWall', () => {
  it('fits as many columns as the width allows and fills the width', () => {
    const l = layoutPhotoWall(base)
    expect(l.cols).toBe(4)
    expect(l.cellW).toBe(150)
    expect(l.cellH).toBe(113) // round(150 * 0.75)
    expect(l.totalH).toBe(3 * 113) // 10 cells / 4 cols = 3 rows
    expect(l.rects[4]).toEqual({ x: 0, y: 113, w: 150, h: 113 })
  })
  it('gives more columns to a wider canvas, and always at least one', () => {
    expect(layoutPhotoWall({ ...base, width: 1200 }).cols).toBe(8)
    expect(layoutPhotoWall({ ...base, width: 100 }).cols).toBe(1)
  })
  it('shifts every cell up by the scroll', () => {
    expect(layoutPhotoWall({ ...base, scrollY: 50 }).rects[0].y).toBe(-50)
  })
  it('handles an empty list', () => {
    expect(layoutPhotoWall({ ...base, count: 0 })).toMatchObject({ rects: [], totalH: 0 })
  })
})

describe('cellAt', () => {
  const { rects } = layoutPhotoWall(base)
  it('finds the cell under a point', () => {
    expect(cellAt(rects, 10, 10)).toBe(0)
    expect(cellAt(rects, 160, 10)).toBe(1)
    expect(cellAt(rects, 10, 120)).toBe(4)
  })
  it('is -1 outside the grid and in the empty tail of the last row', () => {
    expect(cellAt(rects, -1, 5)).toBe(-1)
    expect(cellAt(rects, 5, -1)).toBe(-1)
    expect(cellAt(rects, 700, 5)).toBe(-1)
    expect(cellAt(rects, 400, 2 * 113 + 5)).toBe(-1) // row 3 only has cells 8 and 9
  })
  it('follows the scroll', () => {
    const scrolled = layoutPhotoWall({ ...base, scrollY: 113 }).rects
    expect(cellAt(scrolled, 10, 10)).toBe(4)
  })
})

describe('maxScroll', () => {
  it('is how much taller the grid is than the view, never negative', () => {
    expect(maxScroll(339, 200)).toBe(139)
    expect(maxScroll(100, 200)).toBe(0)
  })
})

describe('visibleRange', () => {
  const o = { count: 100, cols: 5, cellH: 100, viewH: 300 }
  it('covers the visible rows plus a margin row either side', () => {
    expect(visibleRange({ ...o, scrollY: 0 })).toEqual([0, 20]) // rows 0..3 (3 visible + 1 margin)
    expect(visibleRange({ ...o, scrollY: 500 })).toEqual([20, 45]) // rows 4..8
  })
  it('never runs past the list', () => {
    expect(visibleRange({ ...o, count: 12, scrollY: 0 })).toEqual([0, 12])
  })
  it('honours marginRows', () => {
    expect(visibleRange({ ...o, scrollY: 500, marginRows: 0 })).toEqual([25, 40])
  })
})

describe('containRect', () => {
  const box = { x: 100, y: 50, w: 200, h: 100 }
  it('fits a wide image to the box width, centred vertically', () => {
    expect(containRect(400, 100, box)).toEqual({ x: 100, y: 75, w: 200, h: 50 })
  })
  it('fits a tall image to the box height, centred horizontally', () => {
    expect(containRect(100, 400, box)).toEqual({ x: 187.5, y: 50, w: 25, h: 100 })
  })
  it('leaves padding on every side', () => {
    // inner box is 180x80; a 2:1 image is height-limited there: 160x80, centred
    expect(containRect(200, 100, box, 10)).toEqual({ x: 120, y: 60, w: 160, h: 80 })
  })
})

describe('scrollToCell', () => {
  const o = { cols: 5, cellH: 100, viewH: 300, totalH: 2000 }
  it('leaves the scroll alone when the cell is already in view', () => {
    expect(scrollToCell(7, { ...o, scrollY: 0 })).toBe(0)
  })
  it('scrolls down just enough to show a cell below the view', () => {
    expect(scrollToCell(25, { ...o, scrollY: 0 })).toBe(300) // row 5 spans 500..600, view must end at 600
  })
  it('scrolls up to a cell above the view', () => {
    expect(scrollToCell(0, { ...o, scrollY: 400 })).toBe(0)
  })
  it('clamps to the scrollable range', () => {
    expect(scrollToCell(99, { ...o, scrollY: 0 })).toBe(1700)
  })
})
