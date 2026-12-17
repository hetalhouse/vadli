import { describe, expect, it } from 'vitest'
import { clampScroll, contentHeight, fromSaved, gridPlacements, sheetGrid, toSaved, type Placement, type SheetPhoto } from '../src/sheet'

const photo = (id: string, w = 4, h = 3): SheetPhoto => ({ id, width: w, height: h })
const photos = Array.from({ length: 10 }, (_, i) => photo(`p${i}`, i % 2 ? 3 : 4, i % 2 ? 4 : 3))

describe('sheetGrid', () => {
  it('fits whole columns and never goes below 2', () => {
    const g = sheetGrid(1000, 110)
    expect(g.cols).toBe(Math.floor((1000 - 24 + 10) / 120))
    expect(g.cell * g.cols + 10 * (g.cols - 1) + 24).toBeLessThanOrEqual(1000)
    expect(sheetGrid(200, 150).cols).toBe(2) // tiny screens still get two columns
  })
})

describe('gridPlacements', () => {
  const { placements, cell, height } = gridPlacements(photos, 390, 110)

  it('lines the photos up in rows of equal cells, in order', () => {
    expect(placements).toHaveLength(10)
    expect(placements.map((p) => p.id)).toEqual(photos.map((p) => p.id))
    const rows = new Set(placements.map((p) => Math.round((p.top + p.height / 2) / (cell + 10))))
    expect(rows.size).toBeGreaterThan(1)
  })
  it('shows every photo whole: scaled to fit its cell with the right aspect, centred', () => {
    for (const [i, p] of placements.entries()) {
      expect(p.width).toBeLessThanOrEqual(cell + 0.01)
      expect(p.height).toBeLessThanOrEqual(cell + 0.01)
      expect(p.width / p.height).toBeCloseTo(photos[i].width / photos[i].height, 3)
      expect(Math.max(p.width, p.height)).toBeCloseTo(cell, 1) // the long side fills the cell
    }
  })
  it('nothing overlaps', () => {
    for (let i = 0; i < placements.length; i++)
      for (let j = i + 1; j < placements.length; j++) {
        const a = placements[i]
        const b = placements[j]
        const x = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
        const y = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
        expect(x > 0 && y > 0, `${a.id}/${b.id}`).toBe(false)
      }
  })
  it('reports the sheet height, which covers the last row', () => {
    expect(height).toBeGreaterThanOrEqual(Math.max(...placements.map((p) => p.top + p.height)))
  })
  it('handles no photos', () => {
    expect(gridPlacements([], 390, 110)).toMatchObject({ placements: [], height: 24 })
  })
})

describe('scrolling', () => {
  it('clamps to the content', () => {
    expect(clampScroll(-50, 1000, 600)).toBe(0)
    expect(clampScroll(250, 1000, 600)).toBe(250)
    expect(clampScroll(9999, 1000, 600)).toBe(400)
    expect(clampScroll(10, 300, 600)).toBe(0) // content shorter than the screen: no scrolling
    expect(clampScroll(Infinity, 1000, 600)).toBe(400) // "End"
  })
  it('content height is the lowest edge plus a margin', () => {
    expect(contentHeight([{ id: 'a', left: 0, top: 10, width: 5, height: 20 }, { id: 'b', left: 0, top: 100, width: 5, height: 50 }])).toBe(162)
    expect(contentHeight([])).toBe(12)
  })
})

describe('saving and restoring a layout', () => {
  const base = gridPlacements(photos, 390, 110).placements
  const moved: Placement[] = base.map((p, i) => (i === 2 ? { ...p, left: p.left + 50, top: p.top + 80, width: p.width * 2, height: p.height * 2 } : p))

  it('round-trips positions, sizes and removed photos', () => {
    const saved = toSaved(moved.filter((p) => p.id !== 'p5'), ['p5'], 390)
    const r = fromSaved(base, saved, 390)
    expect([...r.deleted]).toEqual(['p5'])
    expect(r.placements.find((p) => p.id === 'p5')).toBeUndefined()
    const p2 = r.placements.find((p) => p.id === 'p2')!
    expect(p2.left).toBeCloseTo(moved[2].left, 0)
    expect(p2.width).toBeCloseTo(moved[2].width, 0)
    expect(r.placements).toHaveLength(9)
  })
  it('scales everything in proportion when the width has changed', () => {
    const saved = toSaved(moved, [], 390)
    const r = fromSaved(base, saved, 780)
    const p2 = r.placements.find((p) => p.id === 'p2')!
    expect(p2.left).toBeCloseTo(moved[2].left * 2, 0)
    expect(p2.top).toBeCloseTo(moved[2].top * 2, 0)
    expect(p2.width).toBeCloseTo(moved[2].width * 2, 0)
  })
  it('puts photos that were not there when it was saved below the rest, keeping their own grid', () => {
    const saved = toSaved(moved.slice(0, 8), [], 390) // p8, p9 are new
    const r = fromSaved(base, saved, 390)
    const bottom = Math.max(...r.placements.filter((p) => !['p8', 'p9'].includes(p.id)).map((p) => p.top + p.height))
    for (const id of ['p8', 'p9']) expect(r.placements.find((p) => p.id === id)!.top).toBeGreaterThanOrEqual(bottom)
    expect(r.placements).toHaveLength(10)
  })
  it('forgets removed photos that no longer exist, and ignores a missing or unknown save', () => {
    const saved = toSaved(moved, ['gone'], 390)
    expect(fromSaved(base, saved, 390).deleted.size).toBe(0)
    expect(fromSaved(base, null, 390).placements).toEqual(base)
    expect(fromSaved(base, { v: 2 } as never, 390).placements).toEqual(base)
  })

  it('remembers the stacking order: the photo that was in front is in front again', () => {
    const stacked = moved.map((p, i) => ({ ...p, z: i === 2 ? 9 : i < 2 ? i : i - 1 })) // p2 raised to the very front
    const r = fromSaved(base, toSaved(stacked, [], 390), 390)
    const order = r.placements.map((p) => p.id)
    expect(order[order.length - 1]).toBe('p2') // drawn last = on top
    expect(order).toHaveLength(10)
    expect(r.placements.every((p) => p.z === undefined)).toBe(true) // the stack index is not left on the placements
  })
  it('a save from before stacking was kept still loads, in the plain order', () => {
    const old = toSaved(moved, [], 390) // no z at all
    expect(Object.values(old.items).every((i) => i.z === undefined)).toBe(true)
    expect(fromSaved(base, old, 390).placements.map((p) => p.id)).toEqual(base.map((p) => p.id))
  })
  it('photos added since it was saved are put in after, on top', () => {
    const saved = toSaved(moved.slice(0, 8).map((p, i) => ({ ...p, z: i })), [], 390)
    const order = fromSaved(base, saved, 390).placements.map((p) => p.id)
    expect(order.slice(-2)).toEqual(['p8', 'p9'])
  })
})
