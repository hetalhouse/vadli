import { describe, expect, it } from 'vitest'
import { sampleItems } from '../src/sample'

describe('sampleItems', () => {
  it('makes the asked number of distinct, ready-to-show photos', () => {
    const items = sampleItems(7)
    expect(items).toHaveLength(7)
    expect(new Set(items.map((i) => i.id)).size).toBe(7)
    for (const i of items) {
      expect(i.kind).toBe('image')
      expect(i.thumb.startsWith('data:image/svg+xml,')).toBe(true) // no network needed
      expect(i.full).toBe(i.thumb)
      expect(i.width).toBeGreaterThan(0)
      expect(i.height).toBeGreaterThan(0)
    }
  })
  it('mixes more than one shape', () => {
    const ratios = new Set(sampleItems(9).map((i) => (i.width / i.height).toFixed(2)))
    expect(ratios.size).toBeGreaterThan(1)
  })
  it('defaults to 60 and tolerates nonsense counts', () => {
    expect(sampleItems()).toHaveLength(60)
    expect(sampleItems(0)).toHaveLength(0)
    expect(sampleItems(-3)).toHaveLength(0)
    expect(sampleItems(2.9)).toHaveLength(2)
  })
})
