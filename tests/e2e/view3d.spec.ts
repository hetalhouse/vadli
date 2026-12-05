import { expect, test } from '@playwright/test'

// The 3D contact sheet needs WebGL; software rendering (SwiftShader) is plenty for a smoke test.
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } })

/** N photos as inline SVGs: same-origin, so they are legal WebGL textures, and nothing touches the network. */
const photos = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="hsl(${(i * 37) % 360} 55% 40%)"/><text x="200" y="165" font-size="90" text-anchor="middle" fill="#fff">${i + 1}</text></svg>`
    const url = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
    return { id: `photo${String(i).padStart(10, '0')}`, kind: 'image', name: `photo-${i + 1}.jpg`, width: 400, height: 300, thumb: url, full: url, texture: url }
  })

async function open3d(page: import('@playwright/test').Page, n = 60) {
  await page.route('**/album.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ title: 'Test album', items: photos(n) }) }))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/view3d.html')
  await page.waitForFunction(() => (window as unknown as { view3d?: unknown }).view3d)
  await page.waitForTimeout(800) // first paint + images decoding
}
const current = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { view3d: { current: string | null } }).view3d.current)

test('3D: the wall renders in a WebGL canvas', async ({ page }) => {
  await open3d(page)
  const size = await page.evaluate(() => {
    const c = document.querySelector('#stage canvas') as HTMLCanvasElement | null
    return c ? { w: c.width, h: c.height } : null
  })
  expect(size).toMatchObject({ w: 1280, h: 800 })
  await expect(page.locator('#msg')).toHaveCount(0)
})

test('3D: a click on a photo opens it, arrows step, Escape closes', async ({ page }) => {
  await open3d(page)
  expect(await current(page)).toBeNull()
  await page.mouse.click(640, 400) // the middle of the wall is a photo
  await expect.poll(() => current(page)).not.toBeNull()
  const first = await current(page)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => current(page)).not.toBe(first)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => current(page)).toBe(first)
  await page.keyboard.press('Escape')
  await expect.poll(() => current(page)).toBeNull()
})

test('3D: stepping wraps around the ends', async ({ page }) => {
  await open3d(page, 5)
  await page.evaluate(() => (window as unknown as { view3d: { open(id: string): void } }).view3d.open('photo0000000004')) // the last
  await expect.poll(() => current(page)).toBe('photo0000000004')
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => current(page)).toBe('photo0000000000')
})

test('3D: with no photos it says what to do instead of showing an empty scene', async ({ page }) => {
  await page.route('**/album.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [] }) }))
  await page.goto('/view3d.html')
  await expect(page.locator('#msg')).toContainText('No photos')
})
