import type { VadliItem } from './types'

/**
 * Generated placeholder photos (coloured, numbered, mixed shapes) so the control runs with no Drive key, no network
 * and no photos: handy for a first try, for tests and for the framework examples.
 */
export function sampleItems(count = 60): VadliItem[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => {
    const w = [400, 300, 500][i % 3]
    const h = [300, 400, 300][(i + 1) % 3]
    const hue = (i * 47) % 360
    const svg =
      `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>` +
      `<rect width='100%' height='100%' fill='hsl(${hue} 60% 45%)'/>` +
      `<text x='50%' y='50%' fill='white' font-family='sans-serif' font-size='48' text-anchor='middle' dominant-baseline='middle'>${i + 1}</text></svg>`
    const data = `data:image/svg+xml,${encodeURIComponent(svg)}`
    return { id: `sample${String(i).padStart(6, '0')}`, kind: 'image' as const, name: `Sample ${i + 1}`, width: w, height: h, thumb: data, full: data }
  })
}
