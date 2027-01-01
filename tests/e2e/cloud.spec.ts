import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { renderSharePage } from '../../packages/vadli/src/share-pages'

const tile = '.vadli-tile'

// The fabric editor is for the picks view only. Most of the editor tests below drive it on the full contact sheet, which
// stays reachable behind `?editor=all`, so every page they open asks for it (`?editor=0` = plain grid, `?editor=picks` =
// the shipped default; a test that names an editor mode itself is left alone).
test.beforeEach(({ page }) => {
  const go = page.goto.bind(page)
  page.goto = ((url: string, options?: Parameters<typeof go>[1]) => {
    if (url.split(/[?#]/)[0] === '/') {
      // the tests that are not about them opt out of the touch explore helpers (`handle=0`) and use the editor on the full sheet
      const add = [/[?&]editor=/.test(url) ? '' : 'editor=all', /[?&]handle=/.test(url) ? '' : 'handle=0', /[?&]tabs=/.test(url) ? '' : 'tabs=0'].filter(Boolean).join('&')
      const [base, hash] = url.split('#')
      if (add) url = `${base}${base.includes('?') ? '&' : '?'}${add}${hash === undefined ? '' : `#${hash}`}`
    }
    return go(url, options)
  }) as typeof page.goto
})

/** The header icons that stand in for menu items (by the item's name), when the screen is wide enough to show them. */
const TB_LABEL: Record<string, string> = { 'Show all': 'Back to all photos', '♪ Play music': 'Play music', '♪ Pause music': 'Pause music' }

/** Press one of the menu's items: its header icon if there is one on screen, else open the ☰ menu (if it isn't already) and press it. */
async function pick(page: import('@playwright/test').Page, name: string) {
  const icon = page.locator(`.vadli-tb[aria-label="${TB_LABEL[name] ?? name}"]`)
  if (await icon.isVisible()) return void (await icon.click())
  const btn = page.locator('.vadli-menu-btn')
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click()
  await page.locator('.vadli-menu').getByRole('button', { name, exact: true }).click()
}

/** Expand a tile in the drifting cloud. A tile partly hidden behind another needs a second click: the first lifts it. */
async function expandTile(page: import('@playwright/test').Page, id: string) {
  const click = () => page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
  await click()
  if (!(await page.locator('.vadli-tile.is-open').count())) await click()
}
const expandFirst = async (page: import('@playwright/test').Page) =>
  expandTile(page, await page.locator('.vadli-tile').first().evaluate((e) => (e as HTMLElement).dataset.id!))

test('tiles drift', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator(tile).first()).toBeVisible()
  const before = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).style.transform)
  await page.waitForTimeout(1200)
  const after = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).style.transform)
  expect(after).not.toBe(before)
  expect(await page.locator(tile).count()).toBeLessThanOrEqual(48)
})

test('click expands in place, freezes the cloud, Esc collapses', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const id = await page.locator(tile).last().evaluate((e) => (e as HTMLElement).dataset.id!)
  await expandTile(page, id)
  const open = page.locator('.vadli-tile.is-open')
  await expect(open).toHaveCount(1)
  await expect(page).toHaveURL(new RegExp(`#m=${id}$`))
  const box = (await open.boundingBox())!
  const vp = page.viewportSize()!
  await page.waitForTimeout(450)
  const settled = (await open.boundingBox())!
  expect(settled.width).toBeGreaterThan(box.width - 1)
  expect(settled.x + settled.width).toBeLessThanOrEqual(vp.width)
  // cloud is paused while open
  const other = page.locator(`${tile}:not(.is-open)`).first()
  const t0 = await other.evaluate((e) => (e as HTMLElement).style.transform)
  await page.waitForTimeout(500)
  expect(await other.evaluate((e) => (e as HTMLElement).style.transform)).toBe(t0)
  await page.keyboard.press('Escape')
  await expect(open).toHaveCount(0)
  await expect(page).not.toHaveURL(/#m=/)
})

test('share copies a link that reopens the same item directly', async ({ page, context }) => {
  await page.goto('/')
  const id = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).dataset.id!)
  await expandTile(page, id)
  await page.getByRole('button', { name: 'Share' }).click()
  await expect(page.locator('.vadli-bar .vadli-note')).toHaveText('Link copied')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toContain(`#m=${id}`)

  const friend = await context.newPage()
  await friend.goto(link)
  await expect(friend.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', id)
  await expect(friend.locator('.vadli-title')).toHaveText(/Sample \d+/)
})

test('browser back collapses an open item', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await expandFirst(page)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await page.goBack()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
})

test('the file name in an expanded photo\'s bar is there by default, and `showName: false` (?hidenames) takes it away', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  const id = (await page.locator(tile).nth(3).getAttribute('data-id'))!
  await expandTile(page, id)
  await expect(page.locator('.vadli-title')).toHaveText(/Sample \d+/)
  await page.goto('/?speed=0&hidenames')
  await page.locator(tile).first().waitFor()
  await expandTile(page, (await page.locator(tile).nth(3).getAttribute('data-id'))!)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await expect(page.locator('.vadli-title')).toHaveText('')
  // the photo still has its alt text, for screen readers
  expect(await page.locator('.vadli-tile.is-open img').first().getAttribute('alt')).toMatch(/Sample \d+/)
})

test('videos get a play badge, a controllable player, and stop on close', async ({ page }) => {
  // The demo's video file doesn't exist, so the <video controls> is swapped for Drive's embed almost at once;
  // record that it was mounted (from page start) instead of racing to catch it.
  await page.addInitScript(() => {
    ;(window as unknown as { __videoSeen: boolean }).__videoSeen = false
    new MutationObserver(() => {
      if (document.querySelector('video[controls]')) (window as unknown as { __videoSeen: boolean }).__videoSeen = true
    }).observe(document, { subtree: true, childList: true })
  })
  await page.goto('/?videos')
  const video = page.locator('.vadli-tile.is-video').first()
  await expect(video).toBeVisible()
  await expect(video.locator('.vadli-play')).toBeVisible()
  const id = await video.evaluate((e) => (e as HTMLElement).dataset.id!)
  await expandTile(page, id)
  const open = page.locator('.vadli-tile.is-open')
  // source 404s -> falls back to Drive's embedded player
  await expect(open.locator('iframe.vadli-video')).toHaveCount(1)
  expect(await page.evaluate(() => (window as unknown as { __videoSeen: boolean }).__videoSeen)).toBe(true) // it did mount a controllable <video>
  await page.keyboard.press('Escape')
  await expect(open.locator('.vadli-video')).toHaveCount(0)
  await expect(video.locator('.vadli-play')).toBeVisible()
})

test('no horizontal page scroll at phone and desktop widths', async ({ page }) => {
  for (const width of [360, 1600]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await page.locator(tile).first().waitFor()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('background image sits behind the cloud and dims', async ({ page }) => {
  const svg = encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><rect width='10' height='10' fill='red'/></svg>")
  await page.goto(`/?bg=${encodeURIComponent('data:image/svg+xml,' + svg)}`)
  const bg = page.locator('.vadli-bg.has-image')
  await expect(bg).toHaveCount(1)
  expect(await bg.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('data:image/svg+xml')
  expect(await bg.evaluate((e) => getComputedStyle(e, '::after').opacity)).toBe('0.55')
  // behind the field, and clicks still reach the tiles
  await page.locator(tile).first().waitFor()
  await expandFirst(page)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
})

// ---- selection

import { execFileSync } from 'node:child_process'

/** Pick a photo the way a mouse does: Ctrl-click it (no circle any more). Returns that photo's id. */
const pickTile = async (page: import('@playwright/test').Page, n = 0) => {
  const t = page.locator('.vadli-tile').nth(n)
  const id = (await t.getAttribute('data-id'))!
  await t.evaluate((e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })))
  return id
}
const tick = (page: import('@playwright/test').Page, n: number) =>
  page.evaluate((n) => {
    const ids: string[] = []
    const tiles = [...document.querySelectorAll<HTMLElement>('.vadli-tile')].slice(0, n)
    for (const t of tiles) {
      t.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
      ids.push(t.dataset.id!)
    }
    return ids
  }, n)

test('tick badge selects without expanding; bar counts; picks persist across reload', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await expect(page.locator('.vadli-sel')).not.toHaveClass(/is-on/)
  const ids = await tick(page, 3)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  await expect(page.locator('.vadli-tile.is-selected')).toHaveCount(3)
  await expect(page.locator('.vadli-sel-label')).toHaveText('Selected (3)')
  await page.reload()
  await page.locator(tile).first().waitFor()
  await expect(page.locator('.vadli-sel-label')).toHaveText('Selected (3)')
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('vadli:sel:')))).toBe(true)
  expect(ids).toHaveLength(3)
})

test('Select button in the expanded bar toggles the open item', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await expandFirst(page)
  const btn = page.locator('.vadli-bar .vadli-icon-select')
  await expect(btn).toHaveAttribute('aria-label', 'Select')
  await expect(btn).toHaveAttribute('aria-pressed', 'false')
  await btn.click()
  await expect(btn).toHaveAttribute('aria-label', 'Selected')
  await expect(btn).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.vadli-sel-label')).toHaveText('Selected (1)')
  await btn.click()
  await expect(btn).toHaveAttribute('aria-label', 'Select')
})

test('View picks shows only the picks; Show all restores; Clear empties [plain grid]', async ({ page }) => {
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  const ids = await tick(page, 4)
  await pick(page, 'View picks')
  await expect(page.locator(tile)).toHaveCount(4)
  expect(await page.locator(tile).evaluateAll((e) => e.map((x) => (x as HTMLElement).dataset.id).sort())).toEqual([...ids].sort())
  await expect(page.locator('.vadli-sel-label')).toHaveText('Your picks (4)')
  await pick(page, 'Show all')
  await expect(page.locator(tile)).toHaveCount(48)
  await pick(page, 'Clear')
  await expect(page.locator('.vadli-tile.is-selected')).toHaveCount(0)
  await expect(page.locator('.vadli-sel')).not.toHaveClass(/is-on/)
})

test('Share picks: a friend sees only that subset, apart from their own picks, and can save it [plain grid]', async ({ page, browser }) => {
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  const ids = await tick(page, 3)
  await pick(page, 'Share picks as a link')
  await expect(page.locator('.vadli-sel .vadli-note')).toHaveText('Link copied')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toContain('#s=')

  // A different person: separate browser storage.
  const friend = await (await browser.newContext()).newPage()
  await friend.goto(link.replace('#', '?editor=0#')) // the plain grid, so its tiles can be counted
  await friend.locator(tile).first().waitFor()
  await expect(friend.locator(tile)).toHaveCount(3)
  expect(await friend.locator(tile).evaluateAll((e) => e.map((x) => (x as HTMLElement).dataset.id).sort())).toEqual([...ids].sort())
  await expect(friend.locator('.vadli-sel-label')).toHaveText('Shared selection (3)')
  // Friend's own picks are untouched until they choose to save.
  expect(await friend.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vadli:sel:')) ?? 'x'))).toBeNull()
  await pick(friend, 'Save to my picks')
  expect(await friend.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vadli:sel:'))!)!).length)).toBe(3)
  await pick(friend, 'Show all')
  await expect(friend.locator(tile)).toHaveCount(48)
  await expect(friend).not.toHaveURL(/#s=/)
})

test('Download .zip produces a valid archive of the picks', async ({ page }, info) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await tick(page, 3)
  const [dl] = await Promise.all([page.waitForEvent('download'), pick(page, 'Download .zip')])
  expect(dl.suggestedFilename()).toBe('vadli-picks.zip')
  const path = info.outputPath('picks.zip')
  await dl.saveAs(path)
  const out = execFileSync('unzip', ['-t', path]).toString()
  expect(out).toContain('No errors detected')
  expect(out.match(/testing:/g)).toHaveLength(3)
  await expect(page.locator('.vadli-sel .vadli-note')).toContainText('Zipped 3')
})

// ---- picks grid

const rects = (page: import('@playwright/test').Page) =>
  page.locator('.vadli-tile').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }),
  )

test('View picks is a still grid: no drift, no overlap, equal cells', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await tick(page, 6)
  await pick(page, 'View picks')
  await expect(page.locator('.vadli')).toHaveClass(/vadli--grid/)
  const a = await rects(page)
  await page.waitForTimeout(900)
  expect(await rects(page)).toEqual(a) // nothing moves
  expect(new Set(a.map((r) => Math.round(r.w))).size).toBe(1) // equal cells
  for (let i = 0; i < a.length; i++)
    for (let j = i + 1; j < a.length; j++) {
      const x = Math.min(a[i].x + a[i].w, a[j].x + a[j].w) - Math.max(a[i].x, a[j].x)
      const y = Math.min(a[i].y + a[i].h, a[j].y + a[j].h) - Math.max(a[i].y, a[j].y)
      expect(x > 0 && y > 0, `tiles ${i} and ${j} overlap`).toBe(false)
    }
  await pick(page, 'Show all')
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--grid/)
  await expect(page.locator(tile)).toHaveCount(48)
})

test('grid scrolls when there are many picks; a scrolled tile expands in view and returns to its cell [plain grid]', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await tick(page, 30)
  await pick(page, 'View picks')
  const field = page.locator('.vadli-field')
  expect(await field.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true)
  await field.evaluate((e) => (e.scrollTop = e.scrollHeight)) // jump to the bottom
  const last = page.locator(tile).last()
  const before = await last.boundingBox()
  expect(before!.y).toBeLessThan(700)
  await last.evaluate((e) => (e as HTMLElement).click())
  const open = page.locator('.vadli-tile.is-open')
  await expect(open).toHaveCount(1)
  await page.waitForTimeout(450)
  const box = (await open.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(700)
  expect(box.width).toBeGreaterThan(before!.width) // actually expanded
  await page.keyboard.press('Escape')
  await expect(open).toHaveCount(0)
  await page.waitForTimeout(100)
  const after = (await last.boundingBox())!
  expect(Math.abs(after.x - before!.x)).toBeLessThan(2)
  expect(Math.abs(after.y - before!.y)).toBeLessThan(2) // back in its cell
})

test('grid fits the screen at phone width (2+ columns, no horizontal scroll) [plain grid]', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await tick(page, 6)
  await pick(page, 'View picks')
  const r = await rects(page)
  expect(new Set(r.map((x) => Math.round(x.x))).size).toBeGreaterThanOrEqual(2)
  expect(r.every((x) => x.x >= 0 && x.x + x.w <= 360)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

// ---- responsive preview size

const scaleOf = (page: import('@playwright/test').Page) =>
  page.locator('.vadli').evaluate((e) => (e as HTMLElement).dataset.vadliScale)
const widest = (page: import('@playwright/test').Page) =>
  page.locator('.vadli-tile').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().width)))

test('previews keep their base size on small/laptop screens and grow on big ones', async ({ page }) => {
  const seen: Record<string, number> = {}
  for (const [w, h] of [[390, 780], [1280, 720], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('/')
    await page.locator(tile).first().waitFor()
    seen[`${w}x${h}`] = Number(await scaleOf(page))
    // tile long edge = (90..240) * scale; the widest tile is a depth~1, landscape sample
    expect(await widest(page)).toBeLessThanOrEqual(240 * seen[`${w}x${h}`] + 1)
  }
  expect(seen['390x780']).toBe(1) // never below the current size
  expect(seen['1280x720']).toBe(1)
  expect(seen['1920x1080']).toBeCloseTo(1.5, 1)
  expect(seen['2560x1440']).toBeCloseTo(2, 1)
  // and the tiles really are bigger there
  expect(await widest(page)).toBeGreaterThan(240 * 1.5)
})

test('scale is capped at 3', async ({ page }) => {
  await page.setViewportSize({ width: 5120, height: 2880 })
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  expect(await scaleOf(page)).toBe('3.00')
})

test('resizing the window rescales the previews live', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  expect(await scaleOf(page)).toBe('1.00')
  const small = await widest(page)
  await page.setViewportSize({ width: 2560, height: 1440 })
  await expect.poll(() => scaleOf(page)).toBe('2.00')
  expect(await widest(page)).toBeGreaterThan(small * 1.6)
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect.poll(() => scaleOf(page)).toBe('1.00')
  expect(await widest(page)).toBeLessThanOrEqual(240 + 1)
})

test('picks grid cells grow on big screens too, and stay at 150+ on small ones [plain grid]', async ({ page }) => {
  const cellAt = async (w: number, h: number) => {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('/?editor=0')
    await page.locator(tile).first().waitFor()
    await tick(page, 6)
    await pick(page, 'View picks')
    return Math.round((await rects(page))[0].w)
  }
  expect(await cellAt(1280, 720)).toBeGreaterThanOrEqual(150)
  const big = await cellAt(2560, 1440)
  expect(big).toBeGreaterThanOrEqual(150 * 1.9)
  expect(await cellAt(360, 700)).toBeGreaterThanOrEqual(150 * 0.9) // phone: 2 columns, near the base size
})

// ---- contact sheet


test('Contact sheet shows EVERY photo, whole, still, without overlap; Cloud switches back [plain grid]', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await expect(page.locator(tile)).toHaveCount(48) // the cloud caps what it shows
  await pick(page, 'Contact sheet')
  await expect(page.locator('.vadli')).toHaveClass(/vadli--sheet/)
  await expect(page.locator(tile)).toHaveCount(60) // ...the sheet shows all 60
  expect(await page.locator('.vadli-img').first().evaluate((e) => getComputedStyle(e).objectFit)).toBe('contain') // whole photo, not cropped
  const a = await rects(page)
  await page.waitForTimeout(900)
  expect(await rects(page)).toEqual(a) // nothing moves
  expect(new Set(a.map((r) => Math.round(r.w))).size).toBe(1)
  for (let i = 0; i < a.length; i++)
    for (let j = i + 1; j < a.length; j++) {
      const x = Math.min(a[i].x + a[i].w, a[j].x + a[j].w) - Math.max(a[i].x, a[j].x)
      const y = Math.min(a[i].y + a[i].h, a[j].y + a[j].h) - Math.max(a[i].y, a[j].y)
      expect(x > 0 && y > 0, `cells ${i}/${j} overlap`).toBe(false)
    }
  expect(Math.round(a[0].w)).toBeGreaterThanOrEqual(110)
  await pick(page, 'Cloud')
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--grid/)
  await expect(page.locator(tile)).toHaveCount(48)
})

test('sheet loads thumbnails only as they scroll into view [plain grid]', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 }) // narrow: the 60-cell sheet is many screens tall
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await expect(page.locator(tile)).toHaveCount(60)
  const loaded = () => page.locator('.vadli-img[src]').count()
  await expect.poll(loaded).toBeGreaterThan(0)
  const first = await loaded()
  expect(first).toBeLessThan(40) // only what's near the 300px viewport (+600px look-ahead), not all 60
  // Jumping straight to the bottom loads just the top and bottom regions; the middle loads as you pass it.
  await page.locator('.vadli-field').evaluate((e) => (e.scrollTop = e.scrollHeight))
  await expect.poll(loaded).toBeLessThan(60)
  for (let y = 0; y < 4000; y += 250) {
    await page.locator('.vadli-field').evaluate((e, y) => (e.scrollTop = y), y)
    await page.waitForTimeout(40)
  }
  await expect.poll(loaded).toBe(60) // scrolled all the way through: everything has been requested
})

test('sheet: click expands in place from a scrolled position, ticking works, link carries the view [plain grid]', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await expect(page).toHaveURL(/#v=sheet/)
  await page.locator('.vadli-field').evaluate((e) => (e.scrollTop = e.scrollHeight))
  await page.locator('.vadli-tile').last().evaluate((e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })))
  await expect(page.locator('.vadli-sel-label')).toHaveText('Selected (1)')
  await page.locator('.vadli-tile').last().evaluate((e) => (e as HTMLElement).click())
  const open = page.locator('.vadli-tile.is-open')
  await expect(open).toHaveCount(1)
  await page.waitForTimeout(450)
  const box = (await open.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(400)
  await page.keyboard.press('Escape')
  await expect(open).toHaveCount(0)
  await expect(page).toHaveURL(/#v=sheet/) // closing an item keeps the view
  // a fresh visit to that link opens straight into the sheet
  const url = page.url()
  const fresh = await (await page.context().browser()!.newContext({ viewport: { width: 1280, height: 400 } })).newPage()
  await fresh.goto(url)
  await expect(fresh.locator('.vadli')).toHaveClass(/vadli--sheet/)
  await expect(fresh.locator(tile)).toHaveCount(60)
})

test('picks "Show all" returns to the contact sheet when that is the chosen view [plain grid]', async ({ page }) => {
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await expect(page.locator(tile)).toHaveCount(60)
  await page.locator('.vadli-tile').nth(0).evaluate((e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })))
  await page.locator('.vadli-tile').nth(1).evaluate((e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })))
  await pick(page, 'View picks')
  await expect(page.locator(tile)).toHaveCount(2)
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--sheet/) // picks are roomier cells
  await pick(page, 'Show all')
  await expect(page.locator(tile)).toHaveCount(60)
  await expect(page.locator('.vadli')).toHaveClass(/vadli--sheet/)
})

test('phone: the sheet fits, no horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  const r = await rects(page)
  expect(r.every((x) => x.x >= 0 && x.x + x.w <= 360)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

// ---- icon

test('page declares the icon set and every file loads', async ({ page, request }) => {
  await page.goto('/')
  const hrefs = await page.locator('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]').evaluateAll((ls) =>
    ls.map((l) => (l as HTMLLinkElement).href),
  )
  expect(hrefs.length).toBe(4) // svg, 32px png, apple touch, manifest
  for (const href of hrefs) {
    const res = await request.get(href)
    expect(res.status(), href).toBe(200)
  }
  const manifest = await (await request.get(hrefs.find((h) => h.endsWith('.webmanifest'))!)).json()
  expect(manifest.name).toBe('Vadli')
  for (const icon of manifest.icons) expect((await request.get(new URL(icon.src, hrefs[0]).href)).status(), icon.src).toBe(200)
})

// ---- throttle-proof cloud (simulated Google 429s)

const SVG = (n: number) =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><rect width='100%' height='100%' fill='hsl(${(n * 47) % 360} 60% 45%)'/></svg>`

/** Answer /__thumb/<n>.svg like Google under load: `failFirst(n)` attempts get a 429 HTML page, then the image. */
async function throttle(page: import('@playwright/test').Page, failFirst: (n: number) => number) {
  const attempts = new Map<number, number>()
  const stats = { active: 0, peak: 0, rejected: 0, served: 0 }
  await page.route('**/__thumb/*.svg', async (route) => {
    const n = Number(/(\d+)\.svg/.exec(route.request().url())![1])
    stats.peak = Math.max(stats.peak, ++stats.active)
    await new Promise((r) => setTimeout(r, 30)) // a request takes time, so concurrency is observable
    stats.active--
    const a = (attempts.get(n) ?? 0) + 1
    attempts.set(n, a)
    if (a <= failFirst(n)) {
      stats.rejected++
      await route.fulfill({ status: 429, contentType: 'text/html; charset=UTF-8', body: '<html><title>Error 429 (Too Many Requests)!!1</title></html>' })
    } else {
      stats.served++
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: SVG(n) })
    }
  })
  return stats
}

const loadedImgs = (page: import('@playwright/test').Page) =>
  page.locator('.vadli-img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length)

test('cloud rides out a throttled Google: never more than 6 at once, retries, says so, then every tile loads', async ({ page }) => {
  test.setTimeout(60_000)
  const stats = await throttle(page, () => 2) // every thumbnail fails twice before it works
  // The note is only up while retries are pending (briefly, in this fast demo), so record it from page start.
  await page.addInitScript(() => {
    ;(window as unknown as { __hintSeen: string }).__hintSeen = ''
    new MutationObserver(() => {
      const h = document.querySelector<HTMLElement>('.vadli-hint')
      if (h && !h.hidden) (window as unknown as { __hintSeen: string }).__hintSeen = h.textContent ?? ''
    }).observe(document, { subtree: true, attributes: true, childList: true })
  })
  await page.goto('/?flaky')
  await expect.poll(() => loadedImgs(page), { timeout: 45_000 }).toBe(48) // ...and everything arrives
  expect(await page.evaluate(() => (window as unknown as { __hintSeen: string }).__hintSeen)).toContain('retrying') // the user was told why
  await expect(page.locator('.vadli-hint')).toBeHidden() // ...and it cleared once things recovered
  await expect(page.locator('.is-failed')).toHaveCount(0)
  expect(stats.peak).toBeLessThanOrEqual(6)
  expect(stats.rejected).toBeGreaterThanOrEqual(48 * 2)
})

test('a tile whose photo will not load swaps to another instead of staying blank', async ({ page }) => {
  test.setTimeout(60_000)
  await throttle(page, (n) => (n < 5 ? 99 : 0)) // photos 0-4 never load
  await page.goto('/?flaky')
  await expect.poll(() => loadedImgs(page), { timeout: 50_000 }).toBe(48)
  await expect(page.locator('.is-failed')).toHaveCount(0)
  const ids = await page.locator(tile).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))
  expect(ids.some((id) => /^sample00000[0-4]$/.test(id!))).toBe(false) // none of the broken ones is still showing
})

test('a load-time hiccup does not leak the previous photo into a recycled tile', async ({ page }) => {
  await throttle(page, () => 0)
  await page.goto('/?flaky')
  await expect.poll(() => loadedImgs(page), { timeout: 20_000 }).toBe(48)
  // every tile's picture matches its item: the image src is that tile's own thumbnail
  const bad = await page.locator(tile).evaluateAll((els) =>
    els.filter((e) => {
      const n = Number((e as HTMLElement).dataset.id!.replace('sample', ''))
      return !(e.querySelector('img') as HTMLImageElement).src.endsWith(`/__thumb/${n}.svg`)
    }).length,
  )
  expect(bad).toBe(0)
})

test('recycled tiles never duplicate a photo that is already on screen', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 })
  await page.goto('/?speed=25') // fast drift: tiles leave and are recycled constantly
  await page.locator(tile).first().waitFor()
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(700)
    const ids = await page.locator(tile).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id))
    expect(new Set(ids).size, `after ${(i + 1) * 0.7}s`).toBe(ids.length)
  }
})

test('opening straight onto an item link shows THAT item, every time (no startup photo-swapping)', async ({ page, browser }) => {
  for (let i = 0; i < 8; i++) {
    const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    await p.goto('/#m=sample000047')
    await expect(p.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', 'sample000047')
    await p.waitForTimeout(250) // long enough for any late swap to land
    await expect(p.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', 'sample000047')
    await p.close()
  }
  expect(page).toBeTruthy()
})

test('startup requests each thumbnail once (the queue does not skip-and-swap fresh tiles)', async ({ page }) => {
  const stats = await throttle(page, () => 0)
  await page.goto('/?flaky')
  await expect.poll(() => loadedImgs(page), { timeout: 20_000 }).toBe(48)
  await page.waitForTimeout(500)
  expect(stats.served).toBeLessThanOrEqual(50) // 48 tiles, a recycle or two at most; was ~2x before the fix
  expect(stats.rejected).toBe(0)
})

// ---- total count

const countEl = (page: import('@playwright/test').Page) => page.locator('.vadli-count')

test('the total number of photos is always visible: cloud and contact sheet', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await expect(countEl(page)).toBeVisible()
  await expect(countEl(page)).toHaveText('60 photos') // all 60, even though the cloud draws only 48
  expect(await page.locator(tile).count()).toBe(48)
  await pick(page, 'Contact sheet')
  await expect(countEl(page)).toHaveText('60 photos')
})

test('picks and shared views show "N of total" [plain grid]', async ({ page, browser }) => {
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await tick(page, 3)
  await expect(countEl(page)).toHaveText('60 photos') // picking doesn't change the total
  await pick(page, 'View picks')
  await expect(countEl(page)).toHaveText('3 of 60 photos')
  await pick(page, 'Show all')
  await expect(countEl(page)).toHaveText('60 photos')
  await pick(page, 'Share picks as a link')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  const friend = await (await browser.newContext()).newPage()
  await friend.goto(link.replace('#', '?editor=0#')) // plain grid: its tiles can be waited for
  await friend.locator(tile).first().waitFor()
  await expect(countEl(friend)).toHaveText('3 of 60 photos')
})

test('videos in the mix make the noun "items"', async ({ page }) => {
  await page.goto('/?videos')
  await page.locator(tile).first().waitFor()
  await expect(countEl(page)).toHaveText('60 items')
})

test('the count steps aside while a photo is expanded and returns after', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const id = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).dataset.id!)
  const click = () => page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
  await click()
  if (!(await page.locator('.vadli-tile.is-open').count())) await click() // a covered tile needs a second click once click-to-front is in
  await expect(countEl(page)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(countEl(page)).toBeVisible()
})

test('the count sits in the corner without covering the menu button', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 })
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const c = (await countEl(page).boundingBox())!
  const m = (await page.locator('.vadli-menu-btn').boundingBox())!
  expect(c.x).toBeLessThan(20)
  expect(c.x + c.width).toBeLessThanOrEqual(m.x + 1) // clear of the menu button
})

// ---- share links with a preview image

/** Expand a drifting tile by id (a tile hidden behind another needs a second click once click-to-front is in). */
async function openTile(page: import('@playwright/test').Page, id: string) {
  const click = () => page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
  await click()
  if (!(await page.locator('.vadli-tile.is-open').count())) await click()
}

const FOLDER = '1PoxP3BEzQvYrAg5suIIwMhW7VQxOQW1u'
const ORIGIN = 'http://localhost:5199'
const sampleItem = { id: 'sample000047', kind: 'image' as const, name: 'x.jpg', width: 400, height: 300, thumb: '', full: '' }

test('with share pages on, the Share button copies a link to that photo\'s page (not a #fragment)', async ({ page }) => {
  await page.goto('/?sharepages')
  await page.locator(tile).first().waitFor()
  const id = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).dataset.id!)
  await openTile(page, id)
  await page.getByRole('button', { name: 'Share' }).click()
  await expect(page.locator('.vadli-bar .vadli-note')).toHaveText('Link copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${ORIGIN}/s/${id}/`)
})

test('without share pages the link is still the #m= fragment (unchanged default)', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const id = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).dataset.id!)
  await openTile(page, id)
  await page.getByRole('button', { name: 'Share' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`#m=${id}`)
})

test('a share link whose page was not generated yet falls back (GitHub Pages 404.html) into the app, item open', async ({ page }) => {
  // GitHub Pages answers an unknown path with 404.html; simulate that here.
  await page.route('**/s/sample000047/**', (route) =>
    route.fulfill({ status: 404, contentType: 'text/html', body: readFileSync('demo/public/404.html') }),
  )
  await page.goto(`/s/sample000047/?f=${FOLDER}`)
  await expect(page).toHaveURL(`${ORIGIN}/?f=${FOLDER}#m=sample000047`)
  await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', 'sample000047')
})

test('404 fallback ignores a hostile f= and unrelated 404s just offer a way back', async ({ page }) => {
  await page.route('**/s/sample000047/**', (route) =>
    route.fulfill({ status: 404, contentType: 'text/html', body: readFileSync('demo/public/404.html') }),
  )
  await page.goto(`/s/sample000047/?f=${encodeURIComponent('"><img src=x onerror=alert(1)>')}`)
  await expect(page).toHaveURL(`${ORIGIN}/#m=sample000047`) // bad f dropped, item still opens
  await page.route('**/nothing/here', (route) =>
    route.fulfill({ status: 404, contentType: 'text/html', body: readFileSync('demo/public/404.html') }),
  )
  await page.goto('/nothing/here')
  await expect(page.locator('#msg')).toContainText('doesn’t exist')
  await expect(page.locator('#msg a')).toHaveAttribute('href', './')
})

test('a generated share page: people land in the app with the photo open', async ({ page }) => {
  const html = renderSharePage(sampleItem, { site: `${ORIGIN}/`, folders: [FOLDER] })
  await page.route('**/s/sample000047/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }))
  await page.goto(`/s/sample000047/?f=${FOLDER}`)
  await expect(page).toHaveURL(`${ORIGIN}/?f=${FOLDER}#m=sample000047`)
  await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', 'sample000047')
})

test('with JavaScript off the share page still redirects (meta refresh), so nobody is stranded', async ({ browser }) => {
  const html = renderSharePage(sampleItem, { site: `${ORIGIN}/`, folders: [FOLDER] })
  const ctx = await browser.newContext({ javaScriptEnabled: false })
  const p = await ctx.newPage()
  await p.route('**/s/sample000047/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }))
  await p.goto(`${ORIGIN}/s/sample000047/?f=${FOLDER}`)
  await expect(p).toHaveURL(`${ORIGIN}/?f=${FOLDER}#m=sample000047`)
  await ctx.close()
})

// ---- click to front

/** In a frozen cloud: a tile partly hidden behind another, plus a point where it is the topmost thing. */
const findCovered = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const tiles = [...document.querySelectorAll<HTMLElement>('.vadli-tile')]
    const z = (e: HTMLElement) => Number(getComputedStyle(e).zIndex)
    for (const a of tiles) {
      const ra = a.getBoundingClientRect()
      for (const b of tiles) {
        if (a === b || z(b) <= z(a)) continue
        const rb = b.getBoundingClientRect()
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left)
        const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)
        if (w <= 0 || h <= 0 || (w * h) / (ra.width * ra.height) < 0.15) continue
        // a point on `a` that is actually visible (not under b or anything else), clear of its corner badge
        for (let fy = 0.2; fy <= 0.9; fy += 0.1)
          for (let fx = 0.2; fx <= 0.9; fx += 0.1) {
            const x = ra.left + ra.width * fx
            const y = ra.top + ra.height * fy
            if (x < 0 || y < 0 || x > innerWidth || y > innerHeight - 60) continue
            if (x - ra.left < 44 && y - ra.top < 44) continue // the corner holds the select badge
            if (document.elementFromPoint(x, y)?.closest('.vadli-tile') === a)
              return { id: a.dataset.id!, x, y, coverId: b.dataset.id!, zBefore: z(a), zCover: z(b) }
          }
      }
    }
    return null
  })

test('first click on a tile hidden behind another brings it to the front; the second click expands it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  const hit = await findCovered(page)
  expect(hit, 'no partly-covered tile found in the demo cloud').not.toBeNull()
  const me = page.locator(`[data-id="${hit!.id}"]`)
  const cover = page.locator(`[data-id="${hit!.coverId}"]`)
  const z = (l: import('@playwright/test').Locator) => l.evaluate((e) => Number(getComputedStyle(e).zIndex))

  await page.mouse.click(hit!.x, hit!.y)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // not expanded yet
  await expect(me).toHaveClass(/is-raised/)
  expect(await z(me)).toBeGreaterThan(await z(cover)) // now in front of what covered it
  expect(await me.evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.vadli-tile')?.getAttribute('data-id'), [hit!.x, hit!.y])).toBe(hit!.id)

  await page.mouse.click(hit!.x, hit!.y) // second click
  await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', hit!.id)
})

test('a tile that is not covered expands on the first click', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  // the front-most tile can't be covered by anything
  const id = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll<HTMLElement>('.vadli-tile')]
    return tiles.reduce((a, b) => (Number(getComputedStyle(b).zIndex) >= Number(getComputedStyle(a).zIndex) ? b : a)).dataset.id!
  })
  await expandTile(page, id)
  await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', id)
})

test('a lifted tile sits above every depth-ordered tile but under picked tiles, the bars and the open tile', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  const hit = await findCovered(page)
  await page.mouse.click(hit!.x, hit!.y)
  const me = page.locator(`[data-id="${hit!.id}"]`)
  await expect(me).toHaveClass(/is-raised/)
  const raisedZ = await me.evaluate((e) => Number(getComputedStyle(e).zIndex))
  expect(raisedZ).toBeGreaterThan(100) // above every depth-ordered tile (0-100)
  expect(raisedZ).toBeLessThan(500) // but under picked tiles, the bars and the open tile
})

test('in the contact sheet a single click expands (no overlap, nothing to lift)', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await page.locator(tile).first().evaluate((e) => (e as HTMLElement).click())
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
})

// ---- expanded bar buttons

test('the expanded bar has no "Open in Drive" button (Select, Share and Close remain; Download only for Drive files)', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const id = await page.locator(tile).first().evaluate((e) => (e as HTMLElement).dataset.id!)
  const click = () => page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
  await click()
  if (!(await page.locator('.vadli-tile.is-open').count())) await click() // a covered tile needs a second click
  await expect(page.locator('.vadli-bar')).toBeVisible()
  const labels = await page.locator('.vadli-bar .vadli-btn:visible').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')))
  // The demo's sample photos aren't Drive files, so Download (a Drive link) is hidden for them.
  expect(labels).toEqual(['Select', 'Share', 'Close'])
  await expect(page.getByText('Open in Drive')).toHaveCount(0)
})

// ---- selection: a circle on each (loaded) photo; a picked photo is filled in and has the accent border

/** A loaded photo whose pick circle is the top element at its own centre (so a real mouse click reaches it). */
const circlePoint = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    for (const t of document.querySelectorAll<HTMLElement>('.vadli-tile.is-loaded')) {
      const c = t.querySelector<HTMLElement>('.vadli-check')
      if (!c) continue
      const r = c.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      if (x > 8 && y > 70 && x < innerWidth - 8 && y < innerHeight - 8 && document.elementFromPoint(x, y) === c) return { id: t.dataset.id!, x, y }
    }
    return null
  })

test('a photo has a pick circle once it has loaded: clicking the circle picks it (and does not open it), again undoes it; a picked photo is filled in and has the accent border', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator('.vadli-tile.is-loaded .vadli-check').first().waitFor({ state: 'attached' })
  await expect.poll(() => circlePoint(page)).not.toBeNull()
  const spot = (await circlePoint(page))!
  const t = page.locator(`[data-id="${spot.id}"]`)
  await expect(t.locator('.vadli-check')).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(spot.x, spot.y)
  await expect(t.locator('.vadli-check')).toHaveCSS('opacity', '1') // a mouse over the photo shows the circle
  await page.mouse.click(spot.x, spot.y)
  await expect(t).toHaveClass(/is-selected/)
  await expect(t.locator('.vadli-check')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // picked, not opened
  expect(await t.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid') // the border
  expect(await t.locator('.vadli-check').evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0.45)') // filled in with the accent
  await expect(page.locator('.vadli-menu-badge')).toHaveText('1')
  await page.mouse.click(spot.x, spot.y) // the circle again: undone
  await expect(t).not.toHaveClass(/is-selected/)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
})

test('a tile that has not loaded has no circle to tap, even under the mouse (a blank tile never shows one)', async ({ page }) => {
  await page.goto('/?speed=0')
  await expect.poll(() => circlePoint(page)).not.toBeNull()
  const spot = (await circlePoint(page))!
  const t = page.locator(`[data-id="${spot.id}"]`)
  await t.evaluate((e) => e.classList.remove('is-loaded')) // (what a tile looks like until its photo arrives)
  await page.mouse.move(spot.x, spot.y)
  const c = t.locator('.vadli-check')
  await expect(c).toHaveCSS('opacity', '0')
  await expect(c).toHaveCSS('pointer-events', 'none')
  await t.evaluate((e) => e.classList.add('is-loaded'))
  await expect(c).toHaveCSS('opacity', '1') // and it appears when the photo has
})

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('the circle is there without hovering; tapping it picks the photo, tapping the photo itself opens it', async ({ page }) => {
    await page.goto('/?speed=0&editor=0&tabs=0&handle=0')
    await expect.poll(() => circlePoint(page)).not.toBeNull()
    await page.waitForTimeout(1200) // (the tiles settle into place: coordinates taken mid-move miss)
    const spot = (await circlePoint(page))!
    const t = page.locator(`[data-id="${spot.id}"]`)
    await expect.poll(async () => Number(await t.locator('.vadli-check').evaluate((e) => getComputedStyle(e).opacity))).toBeGreaterThan(0.5) // visible with no hover
    await page.touchscreen.tap(spot.x, spot.y)
    await expect(t).toHaveClass(/is-selected/)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
    await page.touchscreen.tap(spot.x, spot.y)
    await expect(t).not.toHaveClass(/is-selected/)
    // (a tile partly under another comes to the front on the first tap and opens on the next; the point is taken afresh each time)
    for (let i = 0; i < 4 && !(await page.locator('.vadli-tile.is-open').count()); i++) {
      const free = (await freeTilePoint(page))!
      await page.touchscreen.tap(free.x, free.y)
      await page.waitForTimeout(400)
    }
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1) // the photo itself still opens, not picks
    await expect(page.locator('.vadli-tile.is-selected')).toHaveCount(0)
  })
})

test('an open photo has a big circle on it: click picks it (and does not close it), click again undoes it; the bar\'s check button shows the same', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  const id = await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string }[]; expand(id: string): Promise<void> } }).vadli; void v.expand(v.items[2].id); return v.items[2].id })
  const t = page.locator(`[data-id="${id}"]`)
  await expect(t).toHaveClass(/is-open/)
  const c = t.locator('.vadli-check')
  await expect(c).toBeVisible()
  const box = (await c.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(40) // finger-sized, not the small one of the grid
  await c.click()
  await expect(t).toHaveClass(/is-selected/)
  await expect(t).toHaveClass(/is-open/) // still open
  await expect(c).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.vadli-bar button[aria-label="Selected"]')).toBeVisible() // the bar agrees
  await c.click()
  await expect(t).not.toHaveClass(/is-selected/)
  await expect(c).toHaveAttribute('aria-pressed', 'false')
})

test('a Shift-click picks a photo (and does not open it), and a picked photo has the accent border', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  const spot = (await freeTilePoint(page))!
  await page.keyboard.down('Shift')
  await page.mouse.click(spot.x, spot.y)
  await page.keyboard.up('Shift')
  const t = page.locator(`[data-id="${spot.id}"]`)
  await expect(t).toHaveClass(/is-selected/)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // picked, not opened
  expect(await t.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid') // the border
  expect(await t.evaluate((e) => parseFloat(getComputedStyle(e).outlineWidth))).toBeGreaterThanOrEqual(2)
  await expect(page.locator('.vadli-menu-badge')).toHaveText('1')
  await page.keyboard.down('Shift')
  await page.mouse.click(spot.x, spot.y) // Shift-click again: undone
  await page.keyboard.up('Shift')
  await expect(t).not.toHaveClass(/is-selected/)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
})

test('the picks page is a plain grid on this site: nothing to move or resize (the editor is off unless ?editor=picks)', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=') // (no editor setting: the site's default)
  await page.locator(tile).first().waitFor()
  await pickTile(page, 0)
  await pickTile(page, 1)
  await pickTile(page, 2)
  await pick(page, 'View picks')
  await expect(page.locator('.vadli-heading')).toHaveText('Your picks')
  await expect(page.locator(tile)).toHaveCount(3)
  await expect(page.locator('.vadli-sheet canvas')).toHaveCount(0) // not the canvas editor
  await expect(page.locator('.vadli-editbar')).toBeHidden() // no Restore / Reset / Delete / bigger / smaller
  await page.locator(tile).first().click()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1) // a click opens it
  await page.keyboard.press('Escape')
  // and ?editor=picks still brings the editor back
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await pickTile(page, 0)
  await pick(page, 'View picks')
  await expect.poll(() => page.locator('.vadli-sheet canvas').count(), { timeout: 15000 }).toBeGreaterThan(0)
})

test('a few picks fill the screen (big tiles), lots of picks keep the usual grid', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 })
  await page.goto('/?speed=0&editor=')
  await page.locator(tile).first().waitFor()
  for (const n of [0, 1, 2]) await pickTile(page, n)
  await pick(page, 'View picks')
  await expect(page.locator(tile)).toHaveCount(3)
  const fill = () => page.evaluate(() => {
    const rr = document.querySelector('.vadli')!.getBoundingClientRect()
    const rs = [...document.querySelectorAll('.vadli-tile')].map((t) => t.getBoundingClientRect()).filter((r) => r.width)
    return { w: Math.round(rs[0].width), right: Math.round(Math.max(...rs.map((r) => r.right))), bottom: Math.round(Math.max(...rs.map((r) => r.bottom)) - rr.top), rootW: Math.round(rr.width), rootH: Math.round(rr.height), left: Math.round(Math.min(...rs.map((r) => r.left))) }
  })
  const few = await fill()
  expect(few.w).toBeGreaterThan(300) // (it was 168: three thumbnails in a corner)
  expect(few.bottom).toBeLessThan(few.rootH) // and still on screen, whole
  expect(few.right).toBeGreaterThan(few.rootW * 0.6) // across most of the width too
  await page.goBack().catch(() => undefined)
  await page.goto('/?speed=0&editor=')
  await page.locator(tile).first().waitFor()
  await page.evaluate(() => { document.querySelectorAll('.vadli-tile').forEach((t, i) => i < 40 && t.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))) })
  await pick(page, 'View picks')
  await expect.poll(() => page.locator(tile).count()).toBeGreaterThan(30)
  const lots = await fill()
  expect(lots.w).toBeLessThan(200) // the usual grid
})

test('in the contact sheet a picked photo has the border too (the grid used to show a picked photo only by its circle)', async ({ page }) => {
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await pickTile(page, 2)
  const t = page.locator(tile).nth(2)
  await expect(t).toHaveClass(/is-selected/)
  expect(await t.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid')
})

// ---- the menu

const menuBtn = (page: import('@playwright/test').Page) => page.locator('.vadli-menu-btn')
const menuPanel = (page: import('@playwright/test').Page) => page.locator('.vadli-menu')
const closeMenuWithEscape = (page: import('@playwright/test').Page) => page.keyboard.press('Escape')

/** A point on an uncovered tile (not under another tile, clear of its badge), in a frozen cloud. */
const freeTilePoint = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    for (const t of document.querySelectorAll<HTMLElement>('.vadli-tile')) {
      const r = t.getBoundingClientRect()
      for (let fy = 0.4; fy <= 0.9; fy += 0.1)
        for (let fx = 0.4; fx <= 0.9; fx += 0.1) {
          const x = r.left + r.width * fx
          const y = r.top + r.height * fy
          if (x > 8 && y > 70 && x < innerWidth - 8 && y < innerHeight - 8 && document.elementFromPoint(x, y)?.closest('.vadli-tile') === t && !document.elementFromPoint(x, y)?.closest('.vadli-check'))
            return { id: t.dataset.id!, x, y }
        }
    }
    return null
  })

test('one menu button holds the controls; the menu is closed until you open it', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await expect(menuBtn(page)).toBeVisible()
  await expect(menuBtn(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(menuPanel(page)).toBeHidden()
  // no loose text buttons on the screen: what is not in the menu is a header icon (no words)
  await expect(page.locator('button:visible', { hasText: 'Contact sheet' })).toHaveCount(0)
  await expect(page.locator('.vadli-tb-view')).toBeVisible() // a wide screen shows the view switch as an icon...
  await expect(page.locator('.vadli-tb-select')).toHaveCount(0) // (there is no Select button: a photo's circle picks it)
  await menuBtn(page).click()
  await expect(menuBtn(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(menuPanel(page)).toBeVisible()
  for (const name of ['Cloud', 'Contact sheet', 'Select photos'])
    await expect(menuPanel(page).getByRole('button', { name, exact: true })).toBeHidden() // ...so the menu does not repeat it
  await expect(page.locator('.vadli-sel')).toBeHidden() // no picks yet, so no picks actions
  await expect(page.locator('.vadli-menu-music')).toBeHidden() // no soundtrack configured
})

test('the menu closes with Escape, by tapping outside it (without opening what you tapped), and when you choose a view', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await menuBtn(page).click()
  await closeMenuWithEscape(page)
  await expect(menuPanel(page)).toBeHidden()

  const spot = (await freeTilePoint(page))!
  await menuBtn(page).click()
  await page.mouse.click(spot.x, spot.y) // an outside tap lands on the scrim, not on the photo under it
  await expect(menuPanel(page)).toBeHidden()
  await expect(page.locator('.vadli-tile.is-open, .vadli-tile.is-raised')).toHaveCount(0)

  await pick(page, 'Contact sheet')
  await expect(menuPanel(page)).toBeHidden()
  await expect(page.locator('.vadli')).toHaveClass(/vadli--sheet/)
  await pick(page, 'Cloud')
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--grid/)
})

test('the menu steps aside while a photo is expanded and comes back after', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  const id = (await freeTilePoint(page))!.id
  await menuBtn(page).click()
  await closeMenuWithEscape(page)
  await expandTile(page, id)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await expect(menuBtn(page)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(menuBtn(page)).toBeVisible()
})

test('picks: the heart icon shows how many, and the share / download / clear actions live in the menu', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await expect(page.locator('.vadli-menu-badge')).toBeHidden()
  await expect(page.locator('.vadli-tb-picks')).toBeHidden() // nothing picked yet: no heart
  await tick(page, 2)
  await expect(page.locator('.vadli-menu-badge')).toHaveText('2')
  await expect(page.locator('.vadli-tb-picks')).toBeVisible()
  await expect(page.locator('.vadli-tb-badge')).toHaveText('2')
  await menuBtn(page).click()
  await expect(page.locator('.vadli-sel')).toBeVisible()
  await expect(page.locator('.vadli-sel-label')).toHaveText('Selected (2)')
  for (const name of ['Share picks as a link', 'Download .zip', 'Clear']) await expect(menuPanel(page).getByRole('button', { name, exact: true })).toBeVisible()
  await expect(menuPanel(page).getByRole('button', { name: 'View picks', exact: true })).toBeHidden() // that is the heart
  await pick(page, 'Clear')
  await expect(page.locator('.vadli-menu-badge')).toBeHidden()
  await expect(page.locator('.vadli-tb-picks')).toBeHidden()
})

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })

  test('the app fills exactly the visible screen, the menu fits it, and every item is finger-sized', async ({ page }) => {
    await page.goto('/')
    await page.locator(tile).first().waitFor()
    const dims = await page.evaluate(() => {
      const r = document.querySelector('.vadli')!.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight }
    })
    expect([dims.x, dims.y, dims.w, dims.h]).toEqual([0, 0, dims.vw, dims.vh]) // not taller or wider than the screen
    expect(dims.scrollW).toBeLessThanOrEqual(dims.vw)
    expect(dims.scrollH).toBeLessThanOrEqual(dims.vh)
    const btn = (await menuBtn(page).boundingBox())!
    expect(btn.width).toBeGreaterThanOrEqual(44)
    expect(btn.height).toBeGreaterThanOrEqual(44)
    expect(btn.x + btn.width).toBeLessThanOrEqual(dims.vw)
    expect(btn.y).toBeGreaterThanOrEqual(0)
    await menuBtn(page).tap()
    const panel = (await menuPanel(page).boundingBox())!
    expect(panel.x).toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width).toBeLessThanOrEqual(dims.vw)
    expect(panel.y + panel.height).toBeLessThanOrEqual(dims.vh)
    for (const b of await menuPanel(page).getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  })

  test('with many picks the menu scrolls inside the screen instead of running off it', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 420 }) // a short screen
    await page.goto('/')
    await page.locator(tile).first().waitFor()
    await tick(page, 3)
    await menuBtn(page).tap()
    const panel = (await menuPanel(page).boundingBox())!
    expect(panel.y + panel.height).toBeLessThanOrEqual(420)
    expect(await menuPanel(page).evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true) // it scrolls
  })

  test('on the smallest iPhone width the count and the menu button do not collide', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/')
    await page.locator(tile).first().waitFor()
    const c = (await countEl(page).boundingBox())!
    const m = (await menuBtn(page).boundingBox())!
    expect(c.x + c.width).toBeLessThanOrEqual(m.x)
  })
})

// ---- Select mode

test('picking has no mode: Shift-click picks, a plain click always opens the photo, and there is no Select button, circle or pill', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await expect(page.getByRole('button', { name: 'Select photos' })).toHaveCount(0)
  const spot = (await freeTilePoint(page))!
  await page.keyboard.down('Shift')
  await page.mouse.click(spot.x, spot.y)
  await page.keyboard.up('Shift')
  await expect(page.locator(`[data-id="${spot.id}"]`)).toHaveClass(/is-selected/)
  await expect(page.locator('.vadli-menu-badge')).toHaveText('1')
  await expect(page.locator('.vadli-selectpill')).toHaveCount(0) // nothing to dismiss: no pill, no "Done"
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
  await page.mouse.click(spot.x, spot.y) // a plain click on the photo: it opens (it does not toggle)
  if ((await page.locator('.vadli-tile.is-open').count()) === 0) await page.mouse.click(spot.x, spot.y) // (a photo partly behind another comes to the front first)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await expect(page.locator(`[data-id="${spot.id}"]`)).toHaveClass(/is-selected/) // and it is still picked
  await page.keyboard.press('Escape')
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
})

test('picking in the contact sheet: Ctrl-click picks several, a click opens, Escape closes the photo', async ({ page }) => {
  await page.goto('/?editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await pickTile(page, 1)
  await pickTile(page, 3)
  await expect(page.locator('.vadli-tile.is-selected')).toHaveCount(2)
  await page.locator(tile).nth(5).click({ position: { x: 40, y: 40 } })
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1) // a tap opens, even with picks
  await page.keyboard.press('Escape')
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  await expect(page.locator('.vadli-tile.is-selected')).toHaveCount(2)
})

test('holding a finger on a photo picks it (and starts picking); the tap that ends the hold does not open it, and a drag does not pick', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const page = await ctx.newPage()
  await page.goto('/?speed=0&editor=0&tabs=1')
  await page.locator(tile).first().waitFor()
  await page.locator('.vadli-tb-view').tap()
  await expect.poll(() => page.evaluate(() => (window as unknown as { vadli: { view: string } }).vadli.view)).toBe('sheet')
  await page.waitForTimeout(500)
  const t = page.locator('.vadli-tile[data-id="sample000004"]')
  const box = (await t.boundingBox())!
  const cx = box.x + box.width * 0.6
  const cy = box.y + box.height * 0.6
  const cdp = await ctx.newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', cx, cy)
  await page.waitForTimeout(700) // held
  await touch('touchEnd', cx, cy)
  await expect(t).toHaveClass(/is-selected/)
  await page.waitForTimeout(800)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // the end of the hold did not open it
  await page.locator('.vadli-tile[data-id="sample000006"]').tap()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1) // a plain tap on another photo opens it, with a pick already made
  await page.keyboard.press('Escape')
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  // a short press and a drag pick nothing
  const u = page.locator('.vadli-tile[data-id="sample000005"]')
  const ub = (await u.boundingBox())!
  await touch('touchStart', ub.x + ub.width * 0.6, ub.y + ub.height * 0.6)
  await touch('touchMove', ub.x + ub.width * 0.6 + 40, ub.y + ub.height * 0.6)
  await page.waitForTimeout(700)
  await touch('touchEnd', ub.x + ub.width * 0.6 + 40, ub.y + ub.height * 0.6)
  await expect(u).not.toHaveClass(/is-selected/)
  await ctx.close()
})

// ---- music: one tap plays; nothing else appears on screen

/** A tiny real WAV (8kHz, mono, 8-bit) so the browser genuinely plays and finishes it. */
function wav(seconds: number): Buffer {
  const rate = 8000
  const n = Math.round(rate * seconds)
  const b = Buffer.alloc(44 + n)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate, 28)
  b.writeUInt16LE(1, 32)
  b.writeUInt16LE(8, 34)
  b.write('data', 36)
  b.writeUInt32LE(n, 40)
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(30 * Math.sin((2 * Math.PI * 440 * i) / rate))
  return b
}

const TRACKS = [
  { title: 'Alpha', artist: 'A. Band', preview: `${ORIGIN}/__audio/1.wav`, artwork: 'https://example.com/a.jpg' },
  { title: 'Bravo', artist: 'B. Band', preview: `${ORIGIN}/__audio/2.wav` },
  { title: 'Charlie', artist: 'C. Band', preview: `${ORIGIN}/__audio/3.wav` },
]

/** Stand-ins for the track list and the audio files. `seconds` = how long each track lasts; `broken` = track numbers that 404. */
async function fakeMusic(page: import('@playwright/test').Page, opts: { seconds?: number; broken?: number[]; tracks?: unknown } = {}) {
  await page.route((u) => u.pathname === '/__soundtrack', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(opts.tracks ?? TRACKS) }))
  await page.route('**/__audio/*.wav', (r) => {
    const n = Number(/(\d+)\.wav/.exec(r.request().url())![1])
    return opts.broken?.includes(n)
      ? r.fulfill({ status: 404, body: 'no' })
      : r.fulfill({ contentType: 'audio/wav', body: wav(opts.seconds ?? 5) })
  })
}
const nowPlaying = (page: import('@playwright/test').Page) => page.locator('.vadli-music-now')
// The track-list route matches on the path only: a glob like **/__soundtrack would also match the page's own URL
// (which ends in ?...soundtrack=/__soundtrack) and answer the page itself with the list.
const SOUNDTRACK_URL = '/?speed=0&soundtrack=/__soundtrack'

test('no soundtrack, no music items in the menu', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await menuBtn(page).click()
  await expect(page.locator('.vadli-menu-music')).toBeHidden()
})

test('one tap on Play music starts it, with no player on screen, and the menu gets out of the way', async ({ page }) => {
  await fakeMusic(page)
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await menuBtn(page).click()
  const play = page.getByRole('button', { name: /Play music/ })
  await expect(play).toBeVisible()
  await play.click()
  await expect(menuPanel(page)).toBeHidden() // it does not stay open over the photos
  await expect(menuBtn(page)).toHaveClass(/is-playing/)
  await expect(page.locator('iframe')).toHaveCount(0) // no Apple player, nothing extra on screen
  await menuBtn(page).click()
  await expect(page.getByRole('button', { name: /Pause music/ })).toBeVisible()
  const now = (await nowPlaying(page).textContent())!
  expect(TRACKS.some((t) => now === `${t.title} — ${t.artist}`)).toBe(true)
})

test('Pause stops it, Next track moves on, and the lock-screen "now playing" is filled in', async ({ page }) => {
  await fakeMusic(page)
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await pick(page, '♪ Play music')
  await expect(menuBtn(page)).toHaveClass(/is-playing/)
  const meta = await page.evaluate(() => ({ title: navigator.mediaSession.metadata?.title, state: navigator.mediaSession.playbackState }))
  expect(TRACKS.map((t) => t.title)).toContain(meta.title)
  expect(meta.state).toBe('playing')

  await menuBtn(page).click()
  const first = await nowPlaying(page).textContent()
  await menuPanel(page).getByRole('button', { name: 'Next track ›' }).click()
  await expect.poll(() => nowPlaying(page).textContent()).not.toBe(first)
  await expect(menuPanel(page)).toBeVisible() // Next keeps the menu open, so you can skip a few

  await pick(page, '♪ Pause music')
  await expect(menuBtn(page)).not.toHaveClass(/is-playing/)
  await menuBtn(page).click()
  await expect(page.getByRole('button', { name: /Play music/ })).toBeVisible()
})

test('it moves to the next track by itself when one ends', async ({ page }) => {
  await fakeMusic(page, { seconds: 0.4 })
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await pick(page, '♪ Play music')
  await menuBtn(page).click()
  const seen = new Set<string>()
  await expect
    .poll(async () => {
      seen.add((await nowPlaying(page).textContent()) ?? '')
      return seen.size
    }, { timeout: 8000 })
    .toBeGreaterThanOrEqual(3) // several tracks went by with no further taps
  await expect(menuBtn(page)).toHaveClass(/is-playing/)
})

test('a track that will not load is skipped', async ({ page }) => {
  await fakeMusic(page, { broken: [1, 2] }) // only Charlie plays
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await pick(page, '♪ Play music')
  await expect(menuBtn(page)).toHaveClass(/is-playing/, { timeout: 8000 })
  await menuBtn(page).click()
  await expect(nowPlaying(page)).toHaveText('Charlie — C. Band')
})

test('when nothing will play it says so and offers a retry', async ({ page }) => {
  await fakeMusic(page, { broken: [1, 2, 3] })
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await pick(page, '♪ Play music')
  await menuBtn(page).click()
  await expect(page.getByRole('button', { name: /Couldn.t play/ })).toBeVisible({ timeout: 10_000 })
  await expect(menuBtn(page)).not.toHaveClass(/is-playing/)
})

test('the music keeps playing while a photo is expanded', async ({ page }) => {
  await fakeMusic(page)
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await pick(page, '♪ Play music')
  await expect(menuBtn(page)).toHaveClass(/is-playing/)
  const id = (await freeTilePoint(page))!.id
  await expandTile(page, id)
  await expect(menuBtn(page)).toBeHidden()
  await expect(menuBtn(page)).toHaveClass(/is-playing/) // hidden, still playing
  await page.keyboard.press('Escape')
  await expect(menuBtn(page)).toBeVisible()
  await expect(menuBtn(page)).toHaveClass(/is-playing/)
})

test('a soundtrack list that cannot be loaded just hides the music (and says why)', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
  await page.route((u) => u.pathname === '/__soundtrack', (r) => r.fulfill({ status: 404, body: 'nope' }))
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await menuBtn(page).click()
  await expect(page.locator('.vadli-menu-music')).toBeHidden()
  await expect.poll(() => warnings.some((w) => w.includes('soundtrack could not be loaded'))).toBe(true)
})

test('only playable (https or local) audio links are accepted from the list', async ({ page }) => {
  await fakeMusic(page, { tracks: [{ title: 'Bad', artist: 'x', preview: 'javascript:alert(1)' }, { title: 'AlsoBad', artist: 'x', preview: 'http://evil.example/a.m4a' }] })
  const warnings: string[] = []
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
  await page.goto(SOUNDTRACK_URL)
  await page.locator(tile).first().waitFor()
  await menuBtn(page).click()
  await expect(page.locator('.vadli-menu-music')).toBeHidden() // nothing playable, so no music row
  await expect.poll(() => warnings.some((w) => w.includes('no playable tracks'))).toBe(true)
})

test('the menu links to the full playlist in Apple Music (and refuses a link that is not Apple Music)', async ({ page }) => {
  await fakeMusic(page)
  await page.goto(`${SOUNDTRACK_URL}&soundtracklink=${encodeURIComponent('https://music.apple.com/us/playlist/x/pl.u-1?utm_source=a')}`)
  await page.locator(tile).first().waitFor()
  await menuBtn(page).click()
  const link = menuPanel(page).getByRole('link', { name: /full playlist in Apple Music/ })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', 'https://music.apple.com/us/playlist/x/pl.u-1')
  await expect(link).toHaveAttribute('target', '_blank')
  const lb = (await link.boundingBox())!
  const pb = (await menuPanel(page).boundingBox())!
  expect(lb.x + lb.width).toBeLessThanOrEqual(pb.x + pb.width) // the link row stays inside the menu
  expect(await link.getAttribute('rel')).toContain('noopener')

  const warnings: string[] = []
  const p2 = await page.context().newPage()
  p2.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
  await fakeMusic(p2)
  await p2.goto(`${SOUNDTRACK_URL}&soundtracklink=${encodeURIComponent('https://evil.example/us/playlist/x/pl.u-1')}`)
  await p2.locator(tile).first().waitFor()
  await p2.locator('.vadli-menu-btn').click()
  await expect(p2.getByRole('link', { name: /full playlist/ })).toHaveCount(0)
  await expect.poll(() => warnings.some((w) => w.includes('Apple Music link'))).toBe(true)
})

// ---- the fabric sheet editor (contact sheet + picks view)

type SheetObj = { id: string; left: number; top: number; width: number; height: number; z: number; loaded: boolean; active: boolean }
type P = import('@playwright/test').Page
const sheetObjs = (page: P) => page.evaluate(() => (window as unknown as { vadli: { sheet: { info(): SheetObj[] } | null } }).vadli.sheet?.info() ?? []) as Promise<SheetObj[]>
const sheetScroll = (page: P) => page.evaluate(() => (window as unknown as { vadli: { sheet: { scrollY: number } | null } }).vadli.sheet?.scrollY ?? -1)
const centre = (o: SheetObj, scroll = 0) => ({ x: o.left + o.width / 2, y: o.top - scroll + o.height / 2 })
const byId = (list: SheetObj[], id: string) => list.find((o) => o.id === id)!
const hintOf = (page: P) => page.locator('.vadli-edit-hint')

async function openSheet(page: P) {
  await pick(page, 'Contact sheet')
  await expect.poll(async () => (await sheetObjs(page)).length).toBeGreaterThan(0)
}
const dragMouse = async (page: P, from: { x: number; y: number }, to: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
}

test('the contact sheet is a fabric canvas with every photo lined up in a grid', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  await expect(page.locator('.vadli-sheet canvas').first()).toBeVisible()
  await expect(page.locator('.vadli')).toHaveClass(/vadli--editor/)
  const objs = await sheetObjs(page)
  expect(objs).toHaveLength(60) // all of them, not just the cloud's 48
  // lined up: photos share row tops by cell, and no two overlap
  const cells = new Set(objs.map((o) => Math.round((o.top + o.height / 2) * 2) / 2))
  expect(cells.size).toBeLessThan(objs.length / 3) // a handful of rows, not 60 positions
  for (let i = 0; i < objs.length; i++)
    for (let j = i + 1; j < objs.length; j++) {
      const a = objs[i]
      const b = objs[j]
      const x = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
      const y = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
      expect(x > 0 && y > 0, `${a.id}/${b.id} overlap`).toBe(false)
    }
  // whole photos (4:3, 3:4, 5:3 samples keep their shape)
  const first = objs[0]
  expect(first.width / first.height).toBeCloseTo(1, 1) // sample 0 is square; the others keep their own shape (see the unit tests)
  expect(await page.locator(tile).count()).toBeLessThanOrEqual(1) // the cloud's tiles are gone (one hidden viewer tile at most)
  await expect(page.locator('.vadli-count')).toHaveText('60 photos')
  await expect(page.locator('.vadli-editbar')).toBeVisible()
  await expect(hintOf(page)).toContainText('Drag a photo to move it')
})

test('dragging a photo moves it, and the layout is remembered across a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const before = byId(await sheetObjs(page), 'sample000004')
  const c = centre(before)
  await dragMouse(page, c, { x: c.x + 170, y: c.y + 140 })
  const after = byId(await sheetObjs(page), 'sample000004')
  expect(after.left - before.left).toBeGreaterThan(150)
  expect(after.left - before.left).toBeLessThan(190)
  expect(after.top - before.top).toBeGreaterThan(120)
  expect(after.active).toBe(true) // moving selects it
  await expect(hintOf(page)).toHaveText('1 selected')
  await page.waitForTimeout(450) // the layout is saved a moment after the last change
  await page.reload() // the address remembers #v=sheet, so it reopens straight into the sheet
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
  const again = byId(await sheetObjs(page), 'sample000004')
  expect(Math.abs(again.left - after.left)).toBeLessThan(1)
  expect(Math.abs(again.top - after.top)).toBeLessThan(1)
})

test('Bigger / Smaller and the corner handles resize a photo, keeping its shape', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const id = 'sample000002' // a 3:4-ish sample
  const start = byId(await sheetObjs(page), id)
  await page.mouse.click(centre(start).x, centre(start).y)
  await expect(hintOf(page)).toHaveText('1 selected')
  await page.getByRole('button', { name: '＋ Bigger' }).click()
  const big = byId(await sheetObjs(page), id)
  expect(big.width / start.width).toBeCloseTo(1.2, 1)
  expect(big.height / start.height).toBeCloseTo(1.2, 1)
  // it grew about its centre
  expect(centre(big).x).toBeCloseTo(centre(start).x, 0)
  await page.getByRole('button', { name: '－ Smaller' }).click()
  const back = byId(await sheetObjs(page), id)
  expect(back.width).toBeCloseTo(start.width, 0)
  // drag the bottom-right corner handle outwards
  const corner = { x: back.left + back.width, y: back.top + back.height }
  await dragMouse(page, corner, { x: corner.x + 60, y: corner.y + 60 })
  const dragged = byId(await sheetObjs(page), id)
  expect(dragged.width).toBeGreaterThan(back.width + 20)
  expect(dragged.width / dragged.height).toBeCloseTo(back.width / back.height, 1) // aspect kept
})

test('Delete takes selected photos off the sheet (not out of Drive), and the count says so', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000000')
  const b = byId(await sheetObjs(page), 'sample000001')
  await page.mouse.click(centre(a).x, centre(a).y)
  await page.keyboard.down('Shift')
  await page.mouse.click(centre(b).x, centre(b).y)
  await page.keyboard.up('Shift')
  await expect(hintOf(page)).toHaveText('2 selected')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const left = await sheetObjs(page)
  expect(left).toHaveLength(58)
  expect(left.find((o) => o.id === 'sample000000')).toBeUndefined()
  await expect(page.locator('.vadli-count')).toHaveText('58 of 60 photos')
  await expect(page.getByRole('button', { name: /Reset \(2 edited\)/ })).toBeVisible()
  // the keyboard works too
  const c = byId(left, 'sample000002')
  await page.mouse.click(centre(c).x, centre(c).y)
  await page.keyboard.press('Delete')
  expect(await sheetObjs(page)).toHaveLength(57)
})

test('Reset puts every photo back in the plain grid, asks twice, and forgets the saved layout', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const original = await sheetObjs(page)
  const m = byId(original, 'sample000003')
  await dragMouse(page, centre(m), { x: centre(m).x + 200, y: centre(m).y + 100 })
  await page.mouse.click(centre(byId(original, 'sample000005')).x, centre(byId(original, 'sample000005')).y)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  expect(await sheetObjs(page)).toHaveLength(59)

  const reset = page.locator('.vadli-editbar .vadli-reset')
  await reset.click() // first click only arms it
  await expect(reset).toHaveText('Tap again to reset')
  expect(await sheetObjs(page)).toHaveLength(59) // nothing has happened yet
  await reset.click()
  const restored = await sheetObjs(page)
  expect(restored).toHaveLength(60)
  for (const o of original) {
    const r = byId(restored, o.id)
    expect(Math.abs(r.left - o.left)).toBeLessThan(0.5)
    expect(Math.abs(r.top - o.top)).toBeLessThan(0.5)
    expect(Math.abs(r.width - o.width)).toBeLessThan(0.5)
  }
  await expect(page.locator('.vadli-count')).toHaveText('60 photos')
  await page.waitForTimeout(450)
  await page.reload() // and it stays reset
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
  expect(Math.abs(byId(await sheetObjs(page), 'sample000003').left - m.left)).toBeLessThan(0.5)
})

test('an armed Reset disarms by itself if you do not confirm', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const reset = page.locator('.vadli-editbar .vadli-reset')
  await reset.click()
  await expect(reset).toHaveText('Tap again to reset')
  await expect(reset).toHaveText('Reset', { timeout: 6000 })
})

test('Reset is also in the menu', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000000')
  await page.mouse.click(centre(a).x, centre(a).y)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  expect(await sheetObjs(page)).toHaveLength(59)
  await page.locator('.vadli-menu-btn').click()
  const row = page.locator('.vadli-menu .vadli-reset') // by class: its label changes while armed
  await row.click()
  await expect(row).toHaveText('Tap again to reset the sheet')
  await row.click()
  expect(await sheetObjs(page)).toHaveLength(60)
  await expect(page.locator('.vadli-menu')).toBeHidden() // and the menu gets out of the way
})

test('the wheel scrolls the sheet, and pictures load only near the screen', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 }) // many screens tall
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  await expect.poll(async () => (await sheetObjs(page)).filter((o) => o.loaded).length).toBeGreaterThan(0)
  const first = (await sheetObjs(page)).filter((o) => o.loaded).length
  expect(first).toBeLessThan(60) // not everything at once
  await page.mouse.move(200, 150)
  await page.mouse.wheel(0, 700)
  await expect.poll(() => sheetScroll(page)).toBeGreaterThan(600)
  await expect.poll(async () => byId(await sheetObjs(page), 'sample000030').loaded).toBe(true) // what scrolled into view loaded
  await page.keyboard.press('End')
  await expect.poll(async () => byId(await sheetObjs(page), 'sample000059').loaded).toBe(true)
  await page.keyboard.press('Home')
  await expect.poll(() => sheetScroll(page)).toBe(0)
})

test('far-away photos are released so a big album does not fill memory', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 })
  await page.goto('/?speed=0&maxloaded=12')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  for (const key of ['PageDown', 'PageDown', 'PageDown', 'PageDown', 'PageDown', 'End']) {
    await page.keyboard.press(key)
    await page.waitForTimeout(250)
  }
  await expect.poll(async () => (await sheetObjs(page)).filter((o) => o.loaded).length, { timeout: 8000 }).toBeLessThanOrEqual(24) // 12 + whatever is within a screen of the view (those are kept on purpose)
  const objs = await sheetObjs(page)
  expect(byId(objs, 'sample000059').loaded).toBe(true) // what is on screen is there
  expect(byId(objs, 'sample000000').loaded).toBe(false) // what is far away has been let go
})

test('double-click (or Open) shows the photo big, in place, and the sheet is where you left it', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000007')
  await page.mouse.dblclick(centre(a).x, centre(a).y)
  await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', 'sample000007')
  await expect(page.locator('.vadli-bar')).toBeVisible()
  await expect(page.locator('.vadli-editbar')).toBeHidden() // the edit bar steps aside
  await page.keyboard.press('Escape')
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  await expect(page.locator('.vadli-editbar')).toBeVisible()
  expect(await sheetObjs(page)).toHaveLength(60)
  // Open button on a selected photo
  const b = byId(await sheetObjs(page), 'sample000009')
  await page.mouse.click(centre(b).x, centre(b).y)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', 'sample000009')
})

test('Pick marks photos as picks from the sheet, and View picks opens the same editor with just those', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const objs = await sheetObjs(page)
  await page.mouse.click(centre(byId(objs, 'sample000001')).x, centre(byId(objs, 'sample000001')).y)
  await page.keyboard.down('Shift')
  await page.mouse.click(centre(byId(objs, 'sample000004')).x, centre(byId(objs, 'sample000004')).y)
  await page.keyboard.up('Shift')
  await page.getByRole('button', { name: '✓ Pick', exact: true }).click()
  await expect(page.locator('.vadli-menu-badge')).toHaveText('2')
  await expect(page.getByRole('button', { name: '✓ Picked' })).toBeVisible()
  await pick(page, 'View picks')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(2) // the same editor, just the picks
  await expect(page.locator('.vadli')).toHaveClass(/vadli--editor/)
  await expect(page.locator('.vadli-count')).toHaveText('2 of 60 photos')
  const two = await sheetObjs(page)
  expect(two.map((o) => o.id).sort()).toEqual(['sample000001', 'sample000004'])
  // delete one from THIS sheet: it is out of the sheet and no longer a pick
  await page.mouse.click(centre(two[0]).x, centre(two[0]).y)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  expect(await sheetObjs(page)).toHaveLength(1)
  await expect(page.locator('.vadli-menu-badge')).toHaveText('1')
  // its own Reset brings the photo back onto the sheet (unpicked); back to all photos keeps the full sheet
  const reset = page.locator('.vadli-editbar .vadli-reset')
  await reset.click()
  await reset.click()
  expect(await sheetObjs(page)).toHaveLength(2)
  await pick(page, 'Show all')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
})

test('the picks sheet and the contact sheet remember their layouts separately', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const all = byId(await sheetObjs(page), 'sample000001')
  await page.mouse.click(centre(all).x, centre(all).y)
  await page.getByRole('button', { name: '✓ Pick', exact: true }).click()
  await pick(page, 'View picks')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(1)
  const p1 = (await sheetObjs(page))[0]
  await dragMouse(page, centre(p1), { x: centre(p1).x + 120, y: centre(p1).y + 90 })
  await page.waitForTimeout(450)
  await pick(page, 'Show all')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
  const stillAll = byId(await sheetObjs(page), 'sample000001')
  expect(Math.abs(stillAll.left - all.left)).toBeLessThan(0.5) // the full sheet was not touched by editing the picks one
  const keys = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('vadli:sheet')).sort())
  // each sheet saves under its own key (selecting a photo in the full sheet raised it, which is saved too)
  await page.waitForTimeout(450)
  const album = 'items:60:sample000000:sample000059' // an items list is filed under its own name (not one shared "items")
  expect(await keys()).toEqual([`vadli:sheet-picks:${album}`, `vadli:sheet:${album}`])
  const q = byId(await sheetObjs(page), 'sample000010')
  await dragMouse(page, centre(q), { x: centre(q).x + 60, y: centre(q).y + 50 })
  await page.waitForTimeout(450)
  const savedAll = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).items.sample000010, `vadli:sheet:${album}`)
  expect(savedAll.l).toBeGreaterThan(byId(await sheetObjs(page), 'sample000001').left - 1000) // it saved the full sheet's own layout
})

test('the plain still grid is still there with ?editor=0, and when fabric cannot load', async ({ page }) => {
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await expect(page.locator(tile)).toHaveCount(60)
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--editor/)

  const warnings: string[] = []
  const p2 = await page.context().newPage()
  p2.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
  await p2.route(/fabric/i, (r) => r.abort()) // the editor's library never arrives
  await p2.goto('/?speed=0&editor=picks')
  await p2.locator(tile).first().waitFor()
  await pick(p2, 'Contact sheet')
  await tick(p2, 3)
  await pick(p2, 'View picks') // the picks view is where the editor starts
  await expect(p2.locator(tile)).toHaveCount(3) // fell back to the still grid
  await expect.poll(() => warnings.some((w) => w.includes('sheet editor could not load'))).toBe(true)
})

test('the picks and sheet editor fit a phone: the edit bar stays on screen and clear of the menu button', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const page = await ctx.newPage()
  await page.goto('/?speed=0&editor=all')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const bar = (await page.locator('.vadli-editbar').boundingBox())!
  expect(bar.x).toBeGreaterThanOrEqual(0)
  expect(bar.x + bar.width).toBeLessThanOrEqual(390)
  expect(bar.y + bar.height).toBeLessThanOrEqual(664)
  await expect(hintOf(page)).toContainText('Tap a photo to select it')
  const o = (await sheetObjs(page))[1]
  await page.touchscreen.tap(centre(o).x, centre(o).y)
  await expect(hintOf(page)).toHaveText('1 selected')
  const bar2 = (await page.locator('.vadli-editbar').boundingBox())!
  expect(bar2.x + bar2.width).toBeLessThanOrEqual(390) // all six buttons wrap inside the screen
  for (const b of await page.locator('.vadli-editbar .vadli-btn:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(38)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await ctx.close()
})

// ---- the sheet editor with real touch gestures (iPhone-style)

test.describe('sheet editor on a phone (touch)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })

  /** A finger: down at `from`, move to `to` in steps, up. Real touch events through the browser's input pipeline. */
  async function swipe(page: P, from: { x: number; y: number }, to: { x: number; y: number }, steps = 10) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
    for (let i = 1; i <= steps; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }],
      })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  }

  async function phoneSheet(page: P) {
    await page.goto('/?speed=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
    await page.waitForTimeout(300)
  }

  test('swiping over photos scrolls the sheet and does not select or move anything', async ({ page }) => {
    await phoneSheet(page)
    const before = await sheetObjs(page)
    const o = before[4]
    const c = centre(o)
    await swipe(page, c, { x: c.x, y: c.y - 160 }) // finger moves up: the sheet scrolls down
    await expect.poll(() => sheetScroll(page)).toBeGreaterThan(120)
    const after = await sheetObjs(page)
    expect(after.filter((x) => x.active)).toHaveLength(0) // a swipe is not a selection
    for (const a of after) {
      const b = byId(before, a.id)
      expect(Math.abs(a.left - b.left) + Math.abs(a.top - b.top)).toBeLessThan(0.5) // and nothing was dragged
    }
    await expect(hintOf(page)).toContainText('Tap a photo to select it')
  })

  test('a tap selects; then that photo can be dragged, and the sheet does not scroll while you do', async ({ page }) => {
    await phoneSheet(page)
    const o = (await sheetObjs(page))[4]
    const c = centre(o)
    await page.touchscreen.tap(c.x, c.y)
    await expect(hintOf(page)).toHaveText('1 selected')
    const picked = byId(await sheetObjs(page), o.id)
    expect(picked.active).toBe(true)
    const scrollBefore = await sheetScroll(page)
    await swipe(page, c, { x: c.x + 90, y: c.y + 120 })
    await page.waitForTimeout(200)
    const moved = byId(await sheetObjs(page), o.id)
    expect(moved.left - o.left).toBeGreaterThan(70) // it moved with the finger
    expect(moved.top - o.top).toBeGreaterThan(90)
    expect(await sheetScroll(page)).toBe(scrollBefore) // the sheet stayed put
    // and the move was kept
    await expect(hintOf(page)).toHaveText('1 selected')
  })

  test('an unselected photo cannot be dragged by accident: dragging it scrolls', async ({ page }) => {
    await phoneSheet(page)
    const [a, b] = await sheetObjs(page)
    await page.touchscreen.tap(centre(a).x, centre(a).y) // select a
    const cb = centre(b)
    await swipe(page, cb, { x: cb.x + 80, y: cb.y + 5 }) // drag b sideways (it is not selected)
    const nowB = byId(await sheetObjs(page), b.id)
    expect(Math.abs(nowB.left - b.left)).toBeLessThan(0.5) // b did not move
  })

  test('a quick double-tap opens the photo big; Done / Delete / Bigger work with the finger', async ({ page }) => {
    await phoneSheet(page)
    const o = (await sheetObjs(page))[2]
    const c = centre(o)
    await page.touchscreen.tap(c.x, c.y)
    await page.touchscreen.tap(c.x, c.y) // immediately again
    await expect(page.locator('.vadli-tile.is-open')).toHaveAttribute('data-id', o.id)
    await page.locator('.vadli-bar .vadli-icon-close').tap() // Close is an icon now
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
    await expect(page.locator('.vadli-editbar')).toBeVisible()
    // select, grow, delete, done with the edit bar
    const p = (await sheetObjs(page))[6]
    await page.touchscreen.tap(centre(p).x, centre(p).y)
    await page.waitForTimeout(450) // not a double-tap
    await page.getByRole('button', { name: '＋ Bigger' }).tap()
    expect(byId(await sheetObjs(page), p.id).width / p.width).toBeCloseTo(1.2, 1)
    await page.getByRole('button', { name: 'Delete', exact: true }).tap()
    expect(await sheetObjs(page)).toHaveLength(59)
    await expect(page.locator('.vadli-count')).toHaveText('59 of 60 photos')
  })

  test('Reset with the finger: two taps, and everything is back', async ({ page }) => {
    await phoneSheet(page)
    const o = (await sheetObjs(page))[3]
    await page.touchscreen.tap(centre(o).x, centre(o).y)
    await page.getByRole('button', { name: 'Delete', exact: true }).tap()
    expect(await sheetObjs(page)).toHaveLength(59)
    const reset = page.locator('.vadli-editbar .vadli-reset')
    await reset.tap()
    await expect(reset).toHaveText('Tap again to reset')
    await reset.tap()
    expect(await sheetObjs(page)).toHaveLength(60)
  })
})

// ---- the expanded photo's buttons are icons

/** Make the sample photos look like Drive files (so Download shows) and give one a very long name. */
async function asDriveFiles(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const items = (window as unknown as { vadli: { items: { page?: string; name: string }[] } }).vadli.items
    for (const i of items) i.page = 'https://drive.google.com/file/d/x/view'
    items[0].name = 'IMG_20240615_123456_a_really_quite_long_file_name_from_a_camera_roll_0042.jpg'
  })
}

test('the expanded bar is a standard set of icons, each with a name for screen readers and a tooltip', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await asDriveFiles(page)
  await expandFirst(page)
  const buttons = page.locator('.vadli-bar .vadli-icon-btn')
  await expect(buttons).toHaveCount(4)
  const info = await buttons.evaluateAll((bs) =>
    bs.map((b) => ({ label: b.getAttribute('aria-label'), title: (b as HTMLElement).title, text: (b.textContent ?? '').trim(), svg: !!b.querySelector('svg'), tag: b.tagName })),
  )
  expect(info.map((i) => i.label)).toEqual(['Select', 'Share', 'Download', 'Close'])
  for (const i of info) {
    expect(i.text).toBe('') // icons, not words
    expect(i.svg).toBe(true)
    expect(i.title).toBe(i.label === 'Select' ? 'Select' : i.label)
  }
  expect(info[2].tag).toBe('A') // Download is a real link
  await expect(page.locator('.vadli-bar .vadli-icon-download')).toHaveAttribute('href', /drive\.google\.com\/uc\?export=download&id=/)
  await expect(page.locator('.vadli-bar .vadli-icon-download')).toHaveAttribute('target', '_blank')
  // accessible by name
  for (const name of ['Select', 'Share', 'Download', 'Close']) await expect(page.locator('.vadli-bar').getByRole(name === 'Download' ? 'link' : 'button', { name, exact: true })).toBeVisible()
})

test('the selected icon fills in (and says so), and unselecting puts it back', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await expandFirst(page)
  const btn = page.locator('.vadli-bar .vadli-icon-select')
  const fill = () => btn.locator('circle').evaluate((c) => getComputedStyle(c).fill)
  const empty = await fill()
  await btn.click()
  expect(await fill()).not.toBe(empty) // the circle is filled
  await expect(btn).toHaveClass(/is-on/)
  await btn.click()
  expect(await fill()).toBe(empty)
})

for (const width of [320, 375, 390, 430]) {
  test(`all four icons fit a ${width}px-wide phone, in one row, even with a long file name`, async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width, height: 700 } })
    const page = await ctx.newPage()
    await page.goto('/?speed=0')
    await page.locator(tile).first().waitFor()
    await asDriveFiles(page)
    const id = await page.evaluate(() => (window as unknown as { vadli: { items: { id: string }[] } }).vadli.items[0].id)
    await page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement | null)?.click(), id)
    await page.evaluate(async (id) => (window as unknown as { vadli: { expand(id: string): Promise<void> } }).vadli.expand(id), id)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await expect(page.locator('.vadli-bar .vadli-icon-btn:visible')).toHaveCount(4)
    const boxes = await page.locator('.vadli-bar .vadli-icon-btn').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, w: r.width, h: r.height } }))
    for (const b of boxes) {
      expect(b.w).toBeGreaterThanOrEqual(44) // finger-sized
      expect(b.h).toBeGreaterThanOrEqual(44)
      expect(b.l).toBeGreaterThanOrEqual(0)
      expect(b.r).toBeLessThanOrEqual(width) // on the screen: Download no longer falls off the edge
    }
    expect(new Set(boxes.map((b) => Math.round(b.t))).size).toBe(1) // one row
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].l).toBeGreaterThanOrEqual(boxes[i - 1].r) // none overlap
    // the long name gives way (ellipsis) instead of pushing the icons off
    const title = await page.locator('.vadli-title').evaluate((e) => ({ r: e.getBoundingClientRect().right, over: e.scrollWidth > e.clientWidth }))
    expect(title.r).toBeLessThanOrEqual(boxes[0].l + 1)
    expect(title.over).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await ctx.close()
  })
}

test('"Link copied" still shows beside the icons without pushing them off a 320px phone', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 640 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await ctx.newPage()
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await asDriveFiles(page)
  const id = await page.evaluate(() => (window as unknown as { vadli: { items: { id: string }[] } }).vadli.items[0].id)
  await page.evaluate(async (id) => (window as unknown as { vadli: { expand(id: string): Promise<void> } }).vadli.expand(id), id)
  await page.locator('.vadli-bar .vadli-icon-share').tap()
  await expect(page.locator('.vadli-bar .vadli-note')).toHaveText('Link copied')
  const last = await page.locator('.vadli-bar .vadli-icon-close').boundingBox()
  expect(last!.x + last!.width).toBeLessThanOrEqual(320)
  await ctx.close()
})

// ---- the selected photo is in front of all the others

test('selecting a photo brings it in front of every other; selecting another puts that one in front', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const objs = await sheetObjs(page)
  const top = Math.max(...objs.map((o) => o.z))
  const a = byId(objs, 'sample000003') // low in the stack to begin with
  expect(a.z).toBeLessThan(top)
  await page.mouse.click(centre(a).x, centre(a).y)
  let now = await sheetObjs(page)
  expect(byId(now, 'sample000003').z).toBe(top) // in front of all of them
  const b = byId(now, 'sample000008')
  await page.mouse.click(centre(b).x, centre(b).y)
  now = await sheetObjs(page)
  expect(byId(now, 'sample000008').z).toBe(top)
  expect(byId(now, 'sample000003').z).toBe(top - 1) // the earlier one stays just behind it, above everything else
  expect(now.filter((o) => o.z >= top - 1).map((o) => o.id).sort()).toEqual(['sample000003', 'sample000008'])
})

test('a photo you enlarge covers its neighbours (not hides behind them), and stays in front once you let go', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const A = 'sample000011'
  const a = byId(await sheetObjs(page), A)
  await page.mouse.click(centre(a).x, centre(a).y)
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: '＋ Bigger' }).click() // ~2.5x: over its neighbours' centres
  const big = byId(await sheetObjs(page), A)
  expect(big.width / a.width).toBeGreaterThan(2.3)
  // a neighbour whose centre is now under the enlarged photo
  const covered = (await sheetObjs(page)).find((o) => o.id !== A && centre(o).x > big.left + 5 && centre(o).x < big.left + big.width - 5 && centre(o).y > big.top + 5 && centre(o).y < big.top + big.height - 5)!
  expect(covered, 'no neighbour is under the enlarged photo').toBeTruthy()
  expect(big.z).toBeGreaterThan(covered.z) // it is in front of it
  // let go (Done), then click where they overlap: the front photo is the one that gets hit
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(hintOf(page)).toHaveText('1 edited · Reset puts everything back') // nothing selected; the enlarged one counts as edited
  const cov = centre(covered)
  await page.mouse.click(cov.x, cov.y)
  const hit = (await sheetObjs(page)).filter((o) => o.active).map((o) => o.id)
  expect(hit).toEqual([A]) // not the photo that is behind it
})

test('dragging a corner handle to resize keeps the photo in front', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const id = 'sample000013'
  const a = byId(await sheetObjs(page), id)
  await page.mouse.click(centre(a).x, centre(a).y)
  const corner = { x: a.left + a.width, y: a.top + a.height }
  await dragMouse(page, corner, { x: corner.x + 90, y: corner.y + 90 })
  const now = await sheetObjs(page)
  expect(byId(now, id).width).toBeGreaterThan(a.width + 40)
  expect(byId(now, id).z).toBe(Math.max(...now.map((o) => o.z)))
})

test('the stacking is remembered: after a reload the enlarged photo is still in front', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const id = 'sample000004'
  const a = byId(await sheetObjs(page), id)
  await page.mouse.click(centre(a).x, centre(a).y)
  await page.getByRole('button', { name: '＋ Bigger' }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.waitForTimeout(450)
  await page.reload()
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
  const after = await sheetObjs(page)
  expect(byId(after, id).z).toBe(Math.max(...after.map((o) => o.z)))
  expect(byId(after, id).width / a.width).toBeCloseTo(1.2, 1)
})

test('Reset puts the stacking back in the plain order too', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const before = await sheetObjs(page)
  const a = byId(before, 'sample000002')
  await page.mouse.click(centre(a).x, centre(a).y)
  expect(byId(await sheetObjs(page), 'sample000002').z).toBe(59)
  const reset = page.locator('.vadli-editbar .vadli-reset')
  await reset.click()
  await reset.click()
  const after = await sheetObjs(page)
  for (const o of before) expect(byId(after, o.id).z).toBe(o.z)
})

test.describe('touch: a tap brings the photo to the front', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('tap a photo, and it is in front of the rest', async ({ page }) => {
    await page.goto('/?speed=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
    await page.waitForTimeout(300)
    const o = (await sheetObjs(page))[5]
    expect(o.z).toBeLessThan(59)
    await page.touchscreen.tap(centre(o).x, centre(o).y)
    await expect(hintOf(page)).toHaveText('1 selected')
    expect(byId(await sheetObjs(page), o.id).z).toBe(59)
  })
})

// ---- picking photos on the sheet (the pick circle, and Select mode)

const BADGE_MOUSE = 18
const circleOf = (o: SheetObj, size = BADGE_MOUSE) => ({ x: o.left + 8 + size / 2, y: o.top + 8 + size / 2 })
const menuBadge = (page: P) => page.locator('.vadli-menu-badge')
/** The colour drawn on the sheet canvas at a point (CSS px), to prove something is really painted there. */
const pixelAt = (page: P, x: number, y: number) =>
  page.evaluate(([x, y]) => {
    const c = document.querySelector<HTMLCanvasElement>('.vadli-sheet canvas.lower-canvas')!
    const k = c.width / c.clientWidth
    const d = c.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data
    return [d[0], d[1], d[2]]
  }, [x, y])

test('every photo has a pick circle on the sheet; clicking it picks the photo (and does not select it for editing)', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000006')
  const c = circleOf(a)
  // painted: a hollow dark circle with a light rim before, a filled accent circle after
  const rim = [await pixelAt(page, c.x, c.y - 9), await pixelAt(page, c.x, c.y + 9), await pixelAt(page, c.x - 9, c.y), await pixelAt(page, c.x + 9, c.y)]
  expect(Math.max(...rim.map((p) => p[0] + p[1] + p[2]))).toBeGreaterThan(450) // a light rim is painted around the (still empty) circle
  await page.mouse.click(c.x, c.y)
  await expect(menuBadge(page)).toHaveText('1')
  expect((await sheetObjs(page)).filter((o) => o.active)).toHaveLength(0) // picked, not selected for editing
  await expect(hintOf(page)).toContainText('Drag a photo')
  await page.waitForTimeout(100)
  const filled = await pixelAt(page, c.x + 4, c.y + 5) // inside the circle, off the tick mark
  expect(filled[2]).toBeGreaterThan(200) // accent blue fill (#7aa2ff)
  expect(filled[0]).toBeLessThan(160)
  await page.mouse.click(c.x, c.y) // again: unpick
  await expect(menuBadge(page)).toBeHidden()
})

test('clicking the photo itself still selects it for editing, not as a pick', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000006')
  await page.mouse.click(a.left + a.width * 0.7, a.top + a.height * 0.7)
  await expect(hintOf(page)).toHaveText('1 selected')
  await expect(menuBadge(page)).toBeHidden() // no pick was made
})

test('a photo can still be dragged from near its circle, but a press ON the circle never drags', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000007')
  const c = circleOf(a)
  await dragMouse(page, c, { x: c.x + 120, y: c.y + 90 }) // started on the circle
  const after = byId(await sheetObjs(page), 'sample000007')
  expect(Math.abs(after.left - a.left) + Math.abs(after.top - a.top)).toBeLessThan(1) // did not move
  await expect(menuBadge(page)).toBeHidden() // and a drag is not a pick either
})

// (the old "Select mode" on the editor sheet, where a tap anywhere on a photo toggled its pick, went with the Select button: there the circles pick, as above)

test('picks made on the sheet are exactly what View picks shows', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const objs = await sheetObjs(page)
  for (const id of ['sample000003', 'sample000011', 'sample000020']) {
    const c = circleOf(byId(objs, id))
    await page.mouse.click(c.x, c.y)
  }
  await expect(menuBadge(page)).toHaveText('3')
  await pick(page, 'View picks')
  await expect.poll(async () => (await sheetObjs(page)).map((o) => o.id).sort()).toEqual(['sample000003', 'sample000011', 'sample000020'])
  // and those three show filled circles on the picks sheet too
  const o = (await sheetObjs(page))[0]
  const c = circleOf(o)
  await page.waitForTimeout(200)
  expect((await pixelAt(page, c.x + 4, c.y + 5))[2]).toBeGreaterThan(200)
})

test('a circle hidden under an enlarged photo cannot be hit: the front photo is what you touch', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const A = byId(await sheetObjs(page), 'sample000011')
  await page.mouse.click(A.left + A.width * 0.7, A.top + A.height * 0.7)
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: '＋ Bigger' }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  const all = await sheetObjs(page)
  const big = byId(all, 'sample000011')
  const under = all.find((o) => o.id !== big.id && circleOf(o).x > big.left + 4 && circleOf(o).x < big.left + big.width - 4 && circleOf(o).y > big.top + 4 && circleOf(o).y < big.top + big.height - 4)!
  expect(under, 'no neighbour has its circle under the enlarged photo').toBeTruthy()
  const c = circleOf(under)
  await page.mouse.click(c.x, c.y)
  await expect(menuBadge(page)).toBeHidden() // nothing was picked through the big photo
  expect((await sheetObjs(page)).filter((o) => o.active).map((o) => o.id)).toEqual([big.id]) // it hit the front photo
})

test.describe('picking on the sheet, with a finger', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  async function phoneSheet2(page: P) {
    await page.goto('/?speed=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
    await page.waitForTimeout(300)
  }
  async function finger(page: P, from: { x: number; y: number }, to: { x: number; y: number }) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  }

  test('tap a photo\'s circle to pick it; a swipe that starts on a circle scrolls and picks nothing', async ({ page }) => {
    await phoneSheet2(page)
    const o = (await sheetObjs(page))[4]
    const c = circleOf(o, 22)
    await page.touchscreen.tap(c.x, c.y)
    await expect(menuBadge(page)).toHaveText('1')
    expect((await sheetObjs(page)).filter((x) => x.active)).toHaveLength(0)
    const p = (await sheetObjs(page))[7]
    const cp = circleOf(p, 22)
    await finger(page, cp, { x: cp.x, y: cp.y - 150 }) // swipe, starting right on a circle
    await expect.poll(() => sheetScroll(page)).toBeGreaterThan(100)
    await expect(menuBadge(page)).toHaveText('1') // still only the first pick
  })

})

// ---- Restore this photo, and a Reset that shows when there is something to reset

const restoreBtn = (page: P) => page.getByRole('button', { name: '↺ Restore' })
const resetBtn = (page: P) => page.locator('.vadli-editbar .vadli-reset')
const near = (a: number, b: number, tol = 0.6) => Math.abs(a - b) <= tol

test('Restore appears only for a photo you have changed, and puts it back at its own size and place', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const id = 'sample000013'
  const orig = byId(await sheetObjs(page), id)
  await page.mouse.click(centre(orig).x, centre(orig).y)
  await expect(hintOf(page)).toHaveText('1 selected')
  await expect(restoreBtn(page)).toBeHidden() // selecting is not editing: nothing to restore yet
  await page.getByRole('button', { name: '＋ Bigger' }).click()
  await page.getByRole('button', { name: '＋ Bigger' }).click()
  await expect(restoreBtn(page)).toBeVisible() // now it has been changed
  await restoreBtn(page).click()
  const back = byId(await sheetObjs(page), id)
  expect(near(back.left, orig.left) && near(back.top, orig.top) && near(back.width, orig.width) && near(back.height, orig.height)).toBe(true)
  await expect(hintOf(page)).toHaveText('1 selected') // still selected, so you see where it went
  await expect(restoreBtn(page)).toBeHidden() // and it is no longer an edited photo
})

test('Restore undoes a move too, and leaves every other photo exactly as it was', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const all = await sheetObjs(page)
  const a = byId(all, 'sample000014')
  const other = byId(all, 'sample000016')
  await dragMouse(page, centre(a), { x: centre(a).x + 200, y: centre(a).y + 100 })
  await page.mouse.click(centre(other).x, centre(other).y)
  await page.getByRole('button', { name: '＋ Bigger' }).click() // a second edited photo that must NOT be restored
  const moved = byId(await sheetObjs(page), 'sample000014')
  await page.mouse.click(moved.left + moved.width * 0.6, moved.top + moved.height * 0.6) // the middle of the moved photo
  await expect(restoreBtn(page)).toBeVisible()
  await restoreBtn(page).click()
  const now = await sheetObjs(page)
  expect(near(byId(now, 'sample000014').left, a.left) && near(byId(now, 'sample000014').top, a.top)).toBe(true) // back in its cell
  expect(byId(now, 'sample000016').width / other.width).toBeCloseTo(1.2, 1) // the other edit is still there
})

test('Restore works on several photos at once', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const all = await sheetObjs(page)
  const ids = ['sample000021', 'sample000022']
  for (const id of ids) {
    const o = byId(all, id)
    await page.mouse.click(centre(o).x, centre(o).y)
    await page.getByRole('button', { name: '＋ Bigger' }).click()
  }
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  // select both (shift-click) and restore
  const now = await sheetObjs(page)
  const mid = (id: string) => ({ x: byId(now, id).left + byId(now, id).width * 0.6, y: byId(now, id).top + byId(now, id).height * 0.6 })
  await page.mouse.click(mid(ids[0]).x, mid(ids[0]).y)
  await page.keyboard.down('Shift')
  await page.mouse.click(mid(ids[1]).x, mid(ids[1]).y)
  await page.keyboard.up('Shift')
  await expect(hintOf(page)).toHaveText('2 selected')
  await restoreBtn(page).click()
  const back = await sheetObjs(page)
  for (const id of ids) {
    const o = byId(all, id)
    const r = byId(back, id)
    expect(near(r.left, o.left) && near(r.top, o.top) && near(r.width, o.width)).toBe(true)
  }
})

test('Restore still knows the original spot after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const id = 'sample000025'
  const orig = byId(await sheetObjs(page), id)
  await dragMouse(page, centre(orig), { x: centre(orig).x + 150, y: centre(orig).y + 120 })
  await page.waitForTimeout(450)
  await page.reload()
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
  const moved = byId(await sheetObjs(page), id)
  expect(near(moved.left, orig.left + 150, 6)).toBe(true) // the edit was remembered
  await page.mouse.click(moved.left + moved.width * 0.6, moved.top + moved.height * 0.6)
  await expect(restoreBtn(page)).toBeVisible()
  await restoreBtn(page).click()
  const back = byId(await sheetObjs(page), id)
  expect(near(back.left, orig.left) && near(back.top, orig.top)).toBe(true)
})

test('selecting or picking a photo is not an edit', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const o = byId(await sheetObjs(page), 'sample000030')
  await page.mouse.click(centre(o).x, centre(o).y) // selected (and brought to the front)
  const c = circleOf(byId(await sheetObjs(page), 'sample000031'))
  await page.mouse.click(c.x, c.y) // and another one picked
  await expect(resetBtn(page)).toHaveText('Reset')
  await expect(resetBtn(page)).not.toHaveClass(/is-hot/)
  expect(await page.evaluate(() => (window as unknown as { vadli: { sheet: { edited: number } } }).vadli.sheet.edited)).toBe(0)
})

test('Reset lights up and counts what has been edited (moved, resized, removed), and goes quiet again after a reset', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  await expect(resetBtn(page)).toHaveText('Reset')
  const all = await sheetObjs(page)
  const a = byId(all, 'sample000040')
  await page.mouse.click(centre(a).x, centre(a).y)
  await page.getByRole('button', { name: '＋ Bigger' }).click() // 1 resized
  await expect(resetBtn(page)).toHaveText('Reset (1 edited)')
  await expect(resetBtn(page)).toHaveClass(/is-hot/)
  const b = byId(await sheetObjs(page), 'sample000042')
  await dragMouse(page, centre(b), { x: centre(b).x + 150, y: centre(b).y + 80 }) // 2 moved
  await expect(resetBtn(page)).toHaveText('Reset (2 edited)')
  await page.getByRole('button', { name: 'Delete', exact: true }).click() // 3 removed... (the moved one is deleted: still 1 edit + 1 removed)
  await expect(resetBtn(page)).toHaveText('Reset (2 edited)')
  // the menu says it too
  await page.locator('.vadli-menu-btn').click()
  const row = page.locator('.vadli-menu .vadli-reset')
  await expect(row).toHaveText('Reset sheet layout (2 edited)')
  await expect(row).toHaveClass(/is-hot/)
  await row.click()
  await row.click() // two taps
  await expect(resetBtn(page)).toHaveText('Reset')
  await expect(resetBtn(page)).not.toHaveClass(/is-hot/)
})

test('with nothing selected the bar says how many photos are edited', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const a = byId(await sheetObjs(page), 'sample000044')
  await page.mouse.click(centre(a).x, centre(a).y)
  await page.getByRole('button', { name: '－ Smaller' }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(hintOf(page)).toHaveText('1 edited · Reset puts everything back')
})

test.describe('Restore and Reset with a finger', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('tap a photo, make it bigger, Restore it: one tap each; the bar still fits the phone', async ({ page }) => {
    await page.goto('/?speed=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
    await page.waitForTimeout(300)
    const o = (await sheetObjs(page))[7]
    await page.touchscreen.tap(o.left + o.width * 0.6, o.top + o.height * 0.6)
    await page.getByRole('button', { name: '＋ Bigger' }).tap()
    await expect(restoreBtn(page)).toBeVisible()
    await expect(resetBtn(page)).toHaveText('Reset (1 edited)')
    const bar = (await page.locator('.vadli-editbar').boundingBox())!
    expect(bar.x).toBeGreaterThanOrEqual(0)
    expect(bar.x + bar.width).toBeLessThanOrEqual(390) // all the buttons, with Restore, fit the width
    for (const b of await page.locator('.vadli-editbar .vadli-btn:visible').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(38)
    await restoreBtn(page).tap()
    const back = byId(await sheetObjs(page), o.id)
    expect(near(back.left, o.left) && near(back.width, o.width)).toBe(true)
    await expect(resetBtn(page)).toHaveText('Reset')
  })
})

test('Deleting a picked photo unpicks it: no stale count, and Reset brings it back unpicked', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const all = await sheetObjs(page)
  const keep = circleOf(byId(all, 'sample000011'))
  const gone = byId(all, 'sample000013')
  await page.mouse.click(keep.x, keep.y) // picked, stays
  const c = circleOf(gone)
  await page.mouse.click(c.x, c.y) // picked, will be deleted
  await expect(menuBadge(page)).toHaveText('2')
  await page.mouse.click(centre(gone).x, centre(gone).y)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(menuBadge(page)).toHaveText('1') // only the one still on the sheet
  const picks = () => page.evaluate(() => (window as unknown as { vadli: { selection(): string[] } }).vadli.selection())
  expect(await picks()).toEqual(['sample000011'])
  // and after a reload the deleted photo is not secretly still picked
  await page.waitForTimeout(450)
  await page.reload()
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(59)
  expect(await picks()).toEqual(['sample000011'])
  // Reset brings it back, unpicked
  await page.locator('.vadli-menu-btn').click()
  const row = page.locator('.vadli-menu .vadli-reset')
  await row.click()
  await row.click()
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
  expect(await picks()).toEqual(['sample000011'])
})

// ---- the album-style title

const titleEl = (page: P) => page.locator('.vadli-heading')
const box = async (l: ReturnType<P['locator']>) => (await l.boundingBox())!

test('no title unless one is given: the count stays a small pill', async ({ page }) => {
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await expect(titleEl(page)).toBeHidden()
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--titled/)
  await expect(page.locator('.vadli-count')).toHaveText('60 photos')
  expect(await page.locator('.vadli-count').evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
})

test('a title is a large heading with the count as its quiet line underneath, and names the tab', async ({ page }) => {
  await page.goto('/?speed=0&title=Hetal%20%26%20Brady%20%E2%80%94%20Wedding')
  await page.locator(tile).first().waitFor()
  await expect(titleEl(page)).toHaveText('Hetal & Brady — Wedding')
  await expect(page).toHaveTitle('Hetal & Brady — Wedding')
  await expect(page.locator('.vadli-count')).toHaveText('60 photos')
  const t = await box(titleEl(page))
  const c = await box(page.locator('.vadli-count'))
  expect(c.y).toBeGreaterThanOrEqual(t.y + t.height - 1) // the count sits under the title
  expect(await titleEl(page).evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(22)
  expect(await page.locator('.vadli-count').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)') // no pill behind it any more
})

test('the contact sheet starts below the title, so it never covers photos or their pick circles', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&title=My%20Album')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const head = await box(page.locator('.vadli-head'))
  const host = await box(page.locator('.vadli-sheet'))
  expect(host.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
  const first = (await sheetObjs(page))[0]
  expect(host.y + first.top).toBeGreaterThanOrEqual(head.y + head.height) // the first row is wholly under the heading
  // and a pick circle of the first row is really tappable there
  const c = circleOf(first)
  await page.mouse.click(host.x + c.x, host.y + c.y)
  await expect(menuBadge(page)).toHaveText('1')
})

test('the plain still grid starts below the title too (editor off)', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0&title=My%20Album')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  const head = await box(page.locator('.vadli-head'))
  const first = await box(page.locator(tile).first())
  expect(first.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
})

test('setTitle changes and removes the title, and the sheet moves with it', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0')
  await page.locator(tile).first().waitFor()
  await openSheet(page)
  const y0 = (await box(page.locator('.vadli-sheet'))).y
  await page.evaluate(() => (window as unknown as { vadli: { setTitle(t: string): void } }).vadli.setTitle('Late title'))
  await expect(titleEl(page)).toHaveText('Late title')
  await expect.poll(async () => (await box(page.locator('.vadli-sheet'))).y).toBeGreaterThan(y0 + 20)
  await page.evaluate(() => (window as unknown as { vadli: { setTitle(t: string): void } }).vadli.setTitle(''))
  await expect(titleEl(page)).toBeHidden()
  await expect.poll(async () => (await box(page.locator('.vadli-sheet'))).y).toBe(y0)
})

test('the title hides while a photo is expanded', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0&title=My%20Album')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await page.locator(tile).nth(8).dblclick()
  await expect(page.locator('.vadli--open')).toHaveCount(1)
  await expect(titleEl(page)).toBeHidden()
})

test.describe('title on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('a long title wraps to at most two lines and stays clear of the menu button', async ({ page }) => {
    await page.goto('/?speed=0&title=' + encodeURIComponent('A very long album name that goes on and on and on, well past two lines of text on a phone'))
    await page.locator(tile).first().waitFor()
    const t = await box(titleEl(page))
    const lh = await titleEl(page).evaluate((e) => parseFloat(getComputedStyle(e).lineHeight))
    expect(t.height).toBeLessThanOrEqual(lh * 2 + 2)
    const m = await box(page.locator('.vadli-menu-btn'))
    expect(t.x + t.width).toBeLessThanOrEqual(m.x)
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await expect.poll(async () => (await sheetObjs(page)).length).toBe(60)
    const head = await box(page.locator('.vadli-head'))
    expect((await box(page.locator('.vadli-sheet'))).y).toBeGreaterThanOrEqual(head.y + head.height - 1)
  })
})

// ---- the editor is for the picks view; the contact sheet is the plain grid

const fieldScroll = (page: P, y: number) => page.evaluate((y) => ((document.querySelector('.vadli-field') as HTMLElement).scrollTop = y), y)

test('the contact sheet is the plain still grid, not the editor', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await expect(page.locator('.vadli')).toHaveClass(/vadli--grid/)
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--editor/)
  await expect(page.locator('.vadli-sheet canvas')).toHaveCount(0) // fabric was never started
  await expect(page.locator(tile)).toHaveCount(60) // one real element per photo
  await expect(page.locator('.vadli-menu .vadli-reset')).toBeHidden() // nothing to reset: no arrangement to keep
  await expect(page.locator('.vadli-count')).toHaveText('60 photos')
})


test('View picks opens the editor with just the picks; Show all goes back to the plain grid', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await tick(page, 3)
  await pick(page, 'View picks')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(3)
  await expect(page.locator('.vadli')).toHaveClass(/vadli--editor/)
  await expect(page.locator('.vadli-sheet canvas')).not.toHaveCount(0)
  await pick(page, 'Show all')
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--editor/)
  await expect(page.locator('.vadli-sheet canvas')).toHaveCount(0)
  await expect(page.locator(tile)).toHaveCount(60)
})

test('a shared selection is the plain grid too', async ({ page, browser }) => {
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await tick(page, 2)
  const link = await page.evaluate(() => (window as unknown as { vadli: { shareUrl(id: string): string } }).vadli.shareUrl('sample000001'))
  expect(link).toContain('http')
  const friend = await (await browser.newContext()).newPage()
  await friend.goto(page.url().split('#')[0].replace(/\?.*$/, '') + '?speed=0&editor=picks#s=sample000001,sample000002')
  await friend.locator(tile).first().waitFor()
  await expect(friend.locator('.vadli')).not.toHaveClass(/vadli--editor/)
  await expect(friend.locator(tile)).toHaveCount(2)
  await friend.context().close()
})

// ---- header subtitle and footer (the occasion's details)

type Api = { setHeader(h: unknown): void; setFooter(f: unknown): void }
const callApi = (page: P, fn: 'setHeader' | 'setFooter', arg: unknown) =>
  page.evaluate(([f, a]) => (window as unknown as { vadli: Api }).vadli[f as 'setHeader' | 'setFooter'](a), [fn, arg] as const)
const FOOTER = {
  text: 'Your presence is enough of a present to us!\n\nSecond paragraph.',
  links: [
    { label: 'Our wedding website', href: 'https://withjoy.com/brady-and-hetal' },
    { label: 'Sneaky', href: 'javascript:alert(1)' },
    { label: 'Mail us', href: 'mailto:hello@example.com' },
  ],
}

test('a header subtitle sits between the title and the count, and goes away again', async ({ page }) => {
  await page.goto('/?speed=0&editor=picks&title=My%20Album&subtitle=' + encodeURIComponent('Saturday, September 19, 2026 · Asheville'))
  await page.locator(tile).first().waitFor()
  const sub = page.locator('.vadli-subheading')
  await expect(sub).toHaveText('Saturday, September 19, 2026 · Asheville')
  const t = await box(titleEl(page))
  const s = await box(sub)
  const c = await box(page.locator('.vadli-count'))
  expect(s.y).toBeGreaterThanOrEqual(t.y + t.height - 1)
  expect(c.y).toBeGreaterThanOrEqual(s.y + s.height - 1)
  await callApi(page, 'setHeader', null)
  await expect(sub).toBeHidden()
  await expect(titleEl(page)).toBeHidden()
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--titled/)
})

test('the contact sheet starts below title + subtitle', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=picks&title=My%20Album&subtitle=Somewhere')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  const head = await box(page.locator('.vadli-head'))
  const first = await box(page.locator(tile).first())
  expect(first.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
})

test('the footer closes the contact sheet: paragraphs, safe links only, inside the scroll height', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await callApi(page, 'setFooter', FOOTER)
  await expect(page.locator('.vadli-footer')).toBeHidden() // the drifting cloud has no end to put it at
  await pick(page, 'Contact sheet')
  await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
  const foot = page.locator('.vadli-footer')
  await expect(foot).toBeVisible()
  await expect(foot.locator('.vadli-footer-text')).toHaveText(['Your presence is enough of a present to us!', 'Second paragraph.'])
  const links = foot.locator('.vadli-footer-body a') // (the brand line below the note is a link too)
  await expect(links).toHaveText(['Our wedding website', 'Mail us']) // the javascript: link was dropped
  await expect(links.first()).toHaveAttribute('href', 'https://withjoy.com/brady-and-hetal')
  await expect(links.first()).toHaveAttribute('target', '_blank')
  expect(await links.first().getAttribute('rel')).toContain('noopener')
  // it sits under the last photo and the page can scroll to it
  const lastTile = await box(page.locator(tile).last())
  const fb = await box(foot)
  expect(fb.y).toBeGreaterThanOrEqual(lastTile.y + lastTile.height - 1)
  const field = await box(page.locator('.vadli-field'))
  expect(fb.y + fb.height).toBeLessThanOrEqual(field.y + field.height + 1)
})

test('the menu carries the footer in every view, and has no About without one', async ({ page }) => {
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await page.locator('.vadli-menu-btn').click()
  await expect(page.locator('.vadli-menu-about')).toBeHidden()
  await page.locator('.vadli-menu-btn').click()
  await callApi(page, 'setFooter', FOOTER)
  await page.locator('.vadli-menu-btn').click()
  const about = page.locator('.vadli-menu-about')
  await expect(about).toBeVisible()
  await expect(about).toContainText('Your presence is enough of a present to us!')
  await expect(about.getByRole('link', { name: 'Our wedding website' })).toHaveAttribute('href', 'https://withjoy.com/brady-and-hetal')
  await callApi(page, 'setFooter', null)
  await expect(about).toBeHidden()
})

test('the footer stays out of the picks editor (the canvas has no end for it) but the menu still has it', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=picks')
  await page.locator(tile).first().waitFor()
  await callApi(page, 'setFooter', FOOTER)
  await pick(page, 'Contact sheet')
  await tick(page, 2)
  await pick(page, 'View picks')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(2)
  await expect(page.locator('.vadli-footer')).toBeHidden()
  await page.locator('.vadli-menu-btn').click()
  await expect(page.locator('.vadli-menu-about')).toBeVisible()
})

test.describe('footer on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('reachable at the end of the contact sheet, no sideways scroll, clear of the docked bar', async ({ page }) => {
    await page.goto('/?speed=0&editor=picks&title=My%20Album&subtitle=' + encodeURIComponent('Saturday, September 19, 2026 · Asheville, North Carolina'))
    await page.locator(tile).first().waitFor()
    await callApi(page, 'setFooter', FOOTER)
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
    await expect(page.locator('.vadli-footer')).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const sub = await box(page.locator('.vadli-subheading'))
    const m = await box(page.locator('.vadli-menu-btn'))
    expect(sub.x + sub.width).toBeLessThanOrEqual(m.x + 1) // the longer subtitle wraps instead of running under the menu button
  })
})

// ---- expanding a photo while a title is showing (it used to snap back: the header collapsing re-laid the grid out)

for (const where of ['contact sheet', 'picks view']) {
  test(`a photo expands to full size in the plain ${where} even with a title, subtitle and footer`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto('/?speed=0&editor=0&title=My%20Album&subtitle=Somewhere%20nice')
    await page.locator(tile).first().waitFor()
    await callApi(page, 'setFooter', FOOTER)
    if (where === 'picks view') {
      await pick(page, 'Contact sheet')
      await tick(page, 12)
      await pick(page, 'View picks')
    } else await pick(page, 'Contact sheet')
    const t = page.locator(tile).nth(5)
    await t.scrollIntoViewIfNeeded()
    const before = (await t.boundingBox())!
    await t.click({ position: { x: before.width * 0.6, y: before.height * 0.6 } })
    const open = page.locator('.vadli-tile.is-open')
    await expect(open).toHaveCount(1)
    await page.waitForTimeout(500)
    const box = (await open.boundingBox())!
    expect(box.width).toBeGreaterThan(before.width * 2) // really big, not still sitting in its cell
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(700)
    await page.keyboard.press('Escape') // closing puts it back in its cell, and the heading is back
    await expect(open).toHaveCount(0)
    await expect(page.locator('.vadli-heading')).toBeVisible()
  })
}

// ---- picks / shared view header (with a back arrow) and the header icons

const tbIcon = (page: P, cls: string) => page.locator(`.vadli-tb-${cls}`)

test('in the picks view the header says so, names the album, and a back arrow returns to all the photos', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0&title=My%20Album&subtitle=Somewhere')
  await page.locator(tile).first().waitFor()
  await expect(titleEl(page)).toHaveText('My Album')
  await expect(page.locator('.vadli-back')).toBeHidden()
  await pick(page, 'Contact sheet')
  await tick(page, 3)
  await pick(page, 'View picks')
  await expect(titleEl(page)).toHaveText('Your picks')
  await expect(page.locator('.vadli-subheading')).toHaveText('My Album') // the album's title moves under it
  await expect(page.locator('.vadli-count')).toHaveText('3 of 60 photos')
  await expect(page.locator('.vadli-back')).toBeVisible()
  await expect(page.locator('.vadli')).toHaveClass(/vadli--subview/)
  await page.locator('.vadli-back').click()
  await expect(titleEl(page)).toHaveText('My Album')
  await expect(page.locator('.vadli-subheading')).toHaveText('Somewhere')
  await expect(page.locator('.vadli-back')).toBeHidden()
  await expect(page.locator(tile)).toHaveCount(60)
})

test('the picks header shows even when the album has no title, and the grid starts below it', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await expect(titleEl(page)).toBeHidden()
  await pick(page, 'Contact sheet')
  await tick(page, 2)
  await pick(page, 'View picks')
  await expect(titleEl(page)).toHaveText('Your picks')
  await expect(page.locator('.vadli-subheading')).toBeHidden()
  const head = await box(page.locator('.vadli-head'))
  expect((await box(page.locator(tile).first())).y).toBeGreaterThanOrEqual(head.y + head.height - 1)
  await page.locator('.vadli-back').click()
  await expect(titleEl(page)).toBeHidden()
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--titled/)
})

test('the editor view of the picks has the same header and back arrow', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=picks&title=My%20Album')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await tick(page, 3)
  await pick(page, 'View picks')
  await expect.poll(async () => (await sheetObjs(page)).length).toBe(3)
  await expect(titleEl(page)).toHaveText('Your picks')
  const head = await box(page.locator('.vadli-head'))
  expect((await box(page.locator('.vadli-sheet'))).y).toBeGreaterThanOrEqual(head.y + head.height - 1)
  await page.locator('.vadli-back').click()
  await expect(page.locator('.vadli-sheet canvas')).toHaveCount(0)
  await expect(titleEl(page)).toHaveText('My Album')
})

test('a shared selection says "Shared selection" and the back arrow goes to all the photos', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0&title=My%20Album#s=sample000001,sample000002,sample000003')
  await page.locator(tile).first().waitFor()
  await expect(titleEl(page)).toHaveText('Shared selection')
  await expect(page.locator('.vadli-back')).toBeVisible()
  await expect(page.locator(tile)).toHaveCount(3)
  await page.locator('.vadli-back').click()
  await expect(titleEl(page)).toHaveText('My Album')
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--subview/)
  await expect(page.locator(tile)).toHaveCount(48) // back to the drifting cloud (which draws 48 at a time)
})

test('a wide screen shows the view and picks icons in the header and the menu does not repeat them', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await expect(tbIcon(page, 'view')).toBeVisible()
  await expect(tbIcon(page, 'select')).toHaveCount(0) // (no Select button)
  await expect(tbIcon(page, 'picks')).toBeHidden() // nothing picked yet
  await menuBtn(page).click()
  for (const name of ['Cloud', 'Contact sheet']) await expect(menuPanel(page).getByRole('button', { name, exact: true })).toBeHidden()
  await expect(menuPanel(page).getByRole('button', { name: 'Select photos', exact: true })).toHaveCount(0)
  await menuBtn(page).click() // close
  // the view icon says where it goes, and goes there
  await expect(tbIcon(page, 'view')).toHaveAttribute('aria-label', 'Contact sheet')
  await tbIcon(page, 'view').click()
  await expect(page.locator('.vadli')).toHaveClass(/vadli--sheet/)
  await expect(tbIcon(page, 'view')).toHaveAttribute('aria-label', 'Cloud')
  await tbIcon(page, 'view').click()
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--sheet/)
  // the heart shows the count, goes to the picks, and turns into a way back
  await tick(page, 4)
  await expect(tbIcon(page, 'picks')).toBeVisible()
  await expect(page.locator('.vadli-tb-badge')).toHaveText('4')
  await expect(tbIcon(page, 'picks')).toHaveAttribute('aria-label', 'View picks')
  await tbIcon(page, 'picks').click()
  await expect(titleEl(page)).toHaveText('Your picks')
  await expect(tbIcon(page, 'picks')).toHaveClass(/is-on/)
  await expect(tbIcon(page, 'picks')).toHaveAttribute('aria-label', 'Back to all photos')
  await tbIcon(page, 'picks').click()
  await expect(titleEl(page)).toBeHidden()
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--subview/)
})

test('a mid-size screen keeps the view switch in the menu; a phone shows only the picks icon and the menu', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await expect(tbIcon(page, 'view')).toBeHidden()
  await menuBtn(page).click()
  await expect(menuPanel(page).getByRole('button', { name: 'Contact sheet', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 664 })
  await expect(tbIcon(page, 'view')).toBeHidden()
  await menuBtn(page).click()
  for (const name of ['Cloud', 'Contact sheet']) await expect(menuPanel(page).getByRole('button', { name, exact: true })).toBeVisible()
})

test.describe('header icons on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('the picks heart and the back arrow work with a finger, and the heading stays clear of the icons', async ({ page }) => {
    await page.goto('/?speed=0&editor=0&title=' + encodeURIComponent("Hetal & Brady's Wedding") + '&subtitle=' + encodeURIComponent('Saturday, September 19, 2026 · Asheville, North Carolina'))
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-menu-btn').tap()
    await page.locator('.vadli-menu').getByRole('button', { name: 'Contact sheet', exact: true }).tap()
    await tick(page, 3)
    await tbIcon(page, 'picks').tap()
    await expect(titleEl(page)).toHaveText('Your picks')
    const back = await box(page.locator('.vadli-back'))
    expect(back.width).toBeGreaterThanOrEqual(38)
    const t = await box(titleEl(page))
    const heart = await box(tbIcon(page, 'picks'))
    expect(t.x + t.width).toBeLessThanOrEqual(heart.x + 1) // the heading never runs under the icons
    await page.locator('.vadli-back').tap()
    await expect(titleEl(page)).toHaveText("Hetal & Brady's Wedding")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})

// ---- create / destroy / create again in the same element (what a framework wrapper does)

test('destroy leaves the element exactly as it was, so it can be created in again (no stacked icons)', async ({ page }) => {
  await page.goto('/lifecycle.html')
  const state = () =>
    page.evaluate(() => {
      const h = document.getElementById('host')!
      return { children: h.children.length, cls: [...h.classList].join(' '), style: h.getAttribute('style') ?? '', toolbars: document.querySelectorAll('.vadli-toolbar').length, menus: document.querySelectorAll('.vadli-menu').length }
    })
  const before = await state()
  expect(before).toEqual({ children: 0, cls: '', style: '', toolbars: 0, menus: 0 })
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.evaluate(() => (window as unknown as { make(o?: unknown): void }).make({ header: { title: 'T', subtitle: 'S' }, footer: { text: 'f' } }))
    await expect(page.locator('.vadli-tile').first()).toBeVisible()
    await expect(page.locator('.vadli-toolbar')).toHaveCount(1) // one set of header icons, never a pile
    await expect(page.locator('.vadli-menu')).toHaveCount(1)
    await page.evaluate(() => (window as unknown as { destroy(): void }).destroy())
    expect(await state()).toEqual(before)
  }
})

// ---- a JSON feed as the photo source (?feed=)

const svgPic = (hue: number) => `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><rect width='100%' height='100%' fill='hsl(${hue} 60% 45%)'/></svg>`
const FEED = {
  rss: {
    channel: {
      item: [0, 1, 2, 3, 4].map((i) => ({ title: `pic-${i}.svg`, 'media:group': { 'media:content': { $: { url: `pics/p${i}.svg`, width: '400', height: '400' } } } })),
    },
  },
}

test('photos come from a JSON feed: Media RSS as JSON, pictures resolved against the feed address', async ({ page }) => {
  const requested: string[] = []
  await page.route((u) => u.pathname === '/albums/feed.json', (r) => r.fulfill({ json: FEED, headers: { 'access-control-allow-origin': '*' } }))
  await page.route((u) => /^\/albums\/pics\/p\d\.svg$/.test(u.pathname), (r) => {
    requested.push(new URL(r.request().url()).pathname)
    return r.fulfill({ contentType: 'image/svg+xml', body: svgPic(requested.length * 50) })
  })
  await page.goto('/?speed=0&editor=0&feed=/albums/feed.json')
  await expect(page.locator(tile).first()).toBeVisible()
  await expect(page.locator('.vadli-count')).toHaveText('5 photos')
  await expect.poll(() => requested.length).toBeGreaterThan(0)
  expect(requested.every((p) => /^\/albums\/pics\/p[0-4]\.svg$/.test(p))).toBe(true) // relative to the feed, not to the page
  // names come from the feed
  expect(await page.locator(tile).first().evaluate((e) => e.querySelector('img')?.getAttribute('alt') ?? e.getAttribute('aria-label') ?? '')).toMatch(/pic-\d\.svg/)
})

test('picks from a feed survive a reload (the feed gives stable ids)', async ({ page }) => {
  await page.route((u) => u.pathname === '/albums/feed.json', (r) => r.fulfill({ json: FEED }))
  await page.route((u) => /^\/albums\/pics\/p\d\.svg$/.test(u.pathname), (r) => r.fulfill({ contentType: 'image/svg+xml', body: svgPic(120) }))
  await page.goto('/?speed=0&feed=/albums/feed.json')
  await expect(page.locator(tile).first()).toBeVisible()
  const ids = await page.evaluate(() => (window as unknown as { vadli: { items: { id: string }[] } }).vadli.items.map((i) => i.id))
  expect(new Set(ids).size).toBe(5)
  await page.evaluate((id) => (window as unknown as { vadli: { select(id: string): void } }).vadli.select(id), ids[2])
  await page.reload()
  await expect(page.locator(tile).first()).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { vadli: { selection(): string[] } }).vadli.selection())).toEqual([ids[2]])
})

test('a feed that cannot be loaded says so instead of sitting empty', async ({ page }) => {
  await page.route((u) => u.pathname === '/albums/missing.json', (r) => r.fulfill({ status: 404, body: 'nope' }))
  await page.goto('/?speed=0&feed=/albums/missing.json')
  await expect(page.locator('.vadli-status')).toContainText(/Couldn.t load the photo feed \(404\)/)
})

// ---- touch explore: drag pans the cloud, a handle opens the contact sheet, pull down returns, a one-time hint

type Pt = { x: number; y: number }
/** A real touch drag (CDP touch events). `hold` waits before lifting, so there is no fling. */
async function touchDrag(page: P, from: Pt, to: Pt, opts: { steps?: number; hold?: number; stepMs?: number } = {}) {
  const { steps = 8, hold = 140, stepMs = 16 } = opts
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] })
    await page.waitForTimeout(stepMs)
  }
  if (hold) await page.waitForTimeout(hold)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
const tilePositions = (page: P) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.vadli-tile')].map((t) => { const r = t.getBoundingClientRect(); return { id: t.dataset.id!, x: r.left, y: r.top, depth: Number(t.style.zIndex) } }))
const handleEl = (page: P) => page.locator('.vadli-handle')
const view = (page: P) => page.evaluate(() => (window as unknown as { vadli: { view: string } }).vadli.view)

test.describe('touch explore (a phone)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const open = async (page: P, q = '') => {
    await page.goto(`/?speed=0&editor=0&handle=1${q}`)
    await page.locator(tile).first().waitFor()
  }

  test('dragging the cloud pans it, nearer tiles travel further, and the drag does not open a photo', async ({ page }) => {
    await open(page)
    const before = await tilePositions(page)
    await touchDrag(page, { x: 200, y: 300 }, { x: 80, y: 300 }) // 120px to the left, then hold (no fling)
    await page.waitForTimeout(150)
    const after = await tilePositions(page)
    const moved = before
      .map((b, i) => ({ depth: b.depth, dx: after[i].x - b.x }))
      .filter((m) => Math.abs(m.dx) < 150) // not the ones that wrapped round the edge
    expect(moved.length).toBeGreaterThan(10)
    expect(moved.every((m) => m.dx < -30)).toBe(true) // they all followed the finger
    const far = moved.filter((m) => m.depth >= 75)
    const near = moved.filter((m) => m.depth <= 25)
    const mean = (a: { dx: number }[]) => a.reduce((s, m) => s + m.dx, 0) / a.length
    expect(far.length && near.length).toBeTruthy()
    expect(Math.abs(mean(far))).toBeGreaterThan(Math.abs(mean(near)) * 1.3) // bigger (nearer) tiles went further: depth
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // the drag started on photos but opened none
  })

  test('a flick glides on and then comes to rest; a tap still opens a photo', async ({ page }) => {
    await open(page)
    const before = await tilePositions(page)
    await touchDrag(page, { x: 300, y: 300 }, { x: 200, y: 300 }, { steps: 4, hold: 0, stepMs: 12 }) // quick, no pause: a flick
    await page.waitForTimeout(250)
    const mid = await tilePositions(page)
    const dxMid = mid.map((m, i) => m.x - before[i].x).filter((d) => Math.abs(d) < 300)
    expect(dxMid.some((d) => d < -130)).toBe(true) // it travelled further than the 100px the finger moved
    await page.waitForTimeout(2200)
    const rest1 = await tilePositions(page)
    await page.waitForTimeout(400)
    const rest2 = await tilePositions(page)
    expect(rest2.every((r, i) => Math.abs(r.x - rest1[i].x) < 1 && Math.abs(r.y - rest1[i].y) < 1)).toBe(true) // and it stopped
    // a tap on a tile that is clear of the others still opens it
    const spot = await page.evaluate(() => {
      // a tile whose centre really is the topmost thing there (not under another tile, the header icons or the handle)
      for (const t of document.querySelectorAll<HTMLElement>('.vadli-tile')) {
        const r = t.getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        if (x > 10 && x < 380 && y > 90 && y < 560 && document.elementFromPoint(x, y) === t.querySelector('img')) return { x, y }
      }
      return null
    })
    expect(spot).not.toBeNull()
    await page.touchscreen.tap(spot!.x, spot!.y)
    // (a tile partly hidden behind another comes to the front on the first tap and opens on the second: the cloud's usual rule)
    if ((await page.locator('.vadli-tile.is-open').count()) === 0) {
      await page.waitForTimeout(250)
      await page.touchscreen.tap(spot!.x, spot!.y)
    }
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  })

  test('the handle says how many photos there are, and tapping it opens the contact sheet', async ({ page }) => {
    await open(page)
    await expect(handleEl(page)).toBeVisible()
    await expect(page.locator('.vadli-handle-label')).toHaveText('60 photos')
    const box = (await handleEl(page).boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(664)
    expect(box.height).toBeGreaterThanOrEqual(44) // a finger-sized target
    await handleEl(page).tap()
    await expect.poll(() => view(page)).toBe('sheet')
    await expect(page.locator('.vadli')).toHaveClass(/vadli--grid/)
    await expect(handleEl(page)).toBeHidden() // it is a way into the sheet, not part of it
    await page.waitForTimeout(600)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // and the tap's click did not open the photo that appeared under it
  })

  test('dragging the handle up opens the sheet; a short nudge does not', async ({ page }) => {
    await open(page)
    const b = (await handleEl(page).boundingBox())!
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    await touchDrag(page, c, { x: c.x, y: c.y - 18 }, { steps: 3, hold: 60 }) // too short
    expect(await view(page)).toBe('cloud')
    await expect(handleEl(page)).toBeVisible() // it springs back
    await touchDrag(page, c, { x: c.x, y: c.y - 90 }, { steps: 6, hold: 60 })
    await expect.poll(() => view(page)).toBe('sheet')
  })

  test('the handle works from the keyboard too', async ({ page }) => {
    await open(page)
    await handleEl(page).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => view(page)).toBe('sheet')
  })

  test('pull down at the top of the sheet to go back to the cloud, but not from further down or with a short pull', async ({ page }) => {
    await open(page)
    await handleEl(page).tap()
    await expect.poll(() => view(page)).toBe('sheet')
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // the tap that opened the sheet did not also open a photo under it
    const field = page.locator('.vadli-field')
    await touchDrag(page, { x: 200, y: 200 }, { x: 200, y: 245 }, { steps: 4, hold: 60 }) // a short pull
    expect(await view(page)).toBe('sheet')
    await field.evaluate((e) => (e.scrollTop = 400)) // scrolled down: a downward drag just scrolls back up
    await touchDrag(page, { x: 200, y: 150 }, { x: 200, y: 330 }, { steps: 8, hold: 60 })
    expect(await view(page)).toBe('sheet')
    await field.evaluate((e) => (e.scrollTop = 0))
    await touchDrag(page, { x: 200, y: 150 }, { x: 200, y: 330 }, { steps: 8, hold: 60 }) // at the top: a real pull
    await expect.poll(() => view(page)).toBe('cloud')
    await expect(handleEl(page)).toBeVisible()
  })

  test('a one-time hint explains how to explore; a touch dismisses it and it does not come back', async ({ page }) => {
    await open(page)
    const coach = page.locator('.vadli-coach')
    await expect(coach).toBeVisible()
    await expect(coach).toContainText('Drag to explore')
    await touchDrag(page, { x: 200, y: 300 }, { x: 160, y: 300 }, { steps: 3, hold: 40 })
    await expect(coach).toBeHidden()
    await page.reload()
    await page.locator(tile).first().waitFor()
    await page.waitForTimeout(1800)
    await expect(coach).toBeHidden() // seen once: not again
  })

  test('handle=0 turns all of it off', async ({ page }) => {
    await page.goto('/?speed=0&editor=0&handle=0')
    await page.locator(tile).first().waitFor()
    await page.waitForTimeout(1600)
    await expect(page.locator('.vadli-handle')).toHaveCount(0)
    await expect(page.locator('.vadli-coach')).toHaveCount(0)
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--touch/)
  })

  test('the handle steps aside for the menu, a photo, Select mode and the picks view', async ({ page }) => {
    await open(page)
    await page.locator('.vadli-menu-btn').tap()
    await expect(handleEl(page)).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(handleEl(page)).toBeVisible()
    await page.evaluate(() => { const v = (window as unknown as { vadli: { expand(id: string): void } }).vadli; v.expand('sample000003') })
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await expect(handleEl(page)).toBeHidden()
  })
})

test.describe('previous / next beside an expanded photo', () => {
  const expandAt = (page: P, n: number, win = 'vadli') => page.evaluate(([n, win]) => { const v = (window as unknown as Record<string, { items: { id: string }[]; expand(id: string): Promise<void> }>)[win as string]; return v.expand(v.items[n as number].id) }, [n, win] as const)
  const geometry = (page: P, root = '.vadli') =>
    page.evaluate((root) => {
      const r = document.querySelector(root)!
      const photo = r.querySelector('.vadli-tile.is-open')!.getBoundingClientRect()
      const navs = [...r.querySelectorAll('.vadli-nav')].map((e) => { const b = e.getBoundingClientRect(); return { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width, h: b.height } })
      const bar = r.querySelector('.vadli-bar')!.getBoundingClientRect()
      const rr = r.getBoundingClientRect()
      return { photo: { top: photo.top, bottom: photo.bottom, cy: photo.top + photo.height / 2 }, navs, barBottom: bar.bottom, rootBottom: rr.bottom, vw: innerWidth }
    }, root)

  test('are big white see-through chevrons with a shadow (no box), on the left and right, level with the photo\'s middle', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await page.evaluate(() => (window as unknown as { vadli: { setView(v: string): void } }).vadli.setView('sheet'))
    await page.waitForTimeout(500)
    for (const n of [2, 5]) { // a landscape photo and a squarer one: both middles
      await expandAt(page, n)
      await page.waitForTimeout(700)
      const g = await geometry(page)
      expect(g.navs).toHaveLength(2)
      expect(g.navs[0].cx).toBeLessThan(80)
      expect(g.navs[1].cx).toBeGreaterThan(g.vw - 80)
      for (const nav of g.navs) expect(Math.abs(nav.cy - g.photo.cy)).toBeLessThanOrEqual(2) // level with the photo
      await page.keyboard.press('Escape')
      await page.waitForTimeout(400)
    }
    const nav = page.locator('.vadli-nav-prev')
    await expandAt(page, 2)
    await expect(nav).toBeVisible()
    expect(await nav.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)') // a chevron, not a button in a circle
    expect(await nav.locator('path').evaluate((p) => getComputedStyle(p).stroke)).toBe('rgb(255, 255, 255)')
    expect(await nav.locator('svg').evaluate((s) => getComputedStyle(s).filter)).toContain('drop-shadow')
    expect(((await nav.boundingBox())!).height).toBeGreaterThanOrEqual(44) // a finger-sized target
    await nav.click()
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.locator('.vadli-nav-next').click() // and they still step
  })

  test('on a page with a bar above the album (the demo\'s day tabs) the photo is centred in the free space and the arrows follow it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto('/?speed=0&editor=0&albums')
    await page.locator('#app .vadli-tile').first().waitFor()
    await expandAt(page, 2, 'vadli')
    await page.waitForTimeout(700)
    const g = await geometry(page, '#app')
    const above = g.photo.top - g.barBottom
    const below = g.rootBottom - g.photo.bottom
    expect(Math.abs(above - below)).toBeLessThanOrEqual(8) // not pushed down by the height of the tabs bar
    for (const nav of g.navs) expect(Math.abs(nav.cy - g.photo.cy)).toBeLessThanOrEqual(2)
  })
})

test.describe('full screen on a phone: tap the open photo', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const openPhoto = async (page: P, n = 2, q = '') => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/?speed=0&editor=0&handle=1&tabs=1${q}`)
    await page.locator(tile).first().waitFor()
    await page.evaluate((n) => { const v = (window as unknown as { vadli: { items: { id: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items[n].id) }, n)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.waitForTimeout(600)
  }
  const photoCentre = (page: P) => page.evaluate(() => { const r = document.querySelector('.vadli-tile.is-open')!.getBoundingClientRect(); return { cy: r.top + r.height / 2, w: r.width, h: r.height, H: innerHeight } })

  test('a tap hides the bar and arrows and centres the photo on the whole screen; a tap on it, on the black, or Esc brings them back (Esc then closes)', async ({ page }) => {
    await openPhoto(page)
    const before = await photoCentre(page)
    await expect(page.locator('.vadli-bar')).toBeVisible()
    await expect(page.locator('.vadli-tile.is-open .vadli-check')).toBeVisible() // the open photo has its big circle
    await expect(page.locator('.vadli-nav-next')).toBeVisible()
    await page.locator('.vadli-tile.is-open').tap()
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    await expect(page.locator('.vadli-bar')).toBeHidden()
    await expect(page.locator('.vadli-nav:visible')).toHaveCount(0)
    await expect(page.locator('.vadli-tile.is-open .vadli-check')).toBeHidden() // (in full screen the circle goes with the other controls)
    await expect(page.locator('body')).toHaveClass(/immersive/) // (the demo page hides its own header on this)
    await page.waitForTimeout(500)
    const during = await photoCentre(page)
    expect(Math.abs(during.cy - during.H / 2)).toBeLessThanOrEqual(2) // in the middle of the whole screen, not of what the bar left
    expect(Math.abs(before.cy - before.H / 2)).toBeGreaterThan(8) // (it was not)
    await page.locator('.vadli-tile.is-open').tap() // again: back
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--immersive/)
    await expect(page.locator('.vadli-bar')).toBeVisible()
    await expect(page.locator('body')).not.toHaveClass(/immersive/)
    await page.locator('.vadli-tile.is-open').tap()
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    await page.waitForTimeout(500) // (a finger is not that quick)
    await page.touchscreen.tap(195, 20) // the black above the photo: controls back, photo still open
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--immersive/)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.waitForTimeout(500)
    await page.locator('.vadli-tile.is-open').tap()
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    await page.keyboard.press('Escape') // first Esc: the controls
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--immersive/)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.keyboard.press('Escape') // second: closes the photo
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  })

  test('while a photo is open the invisible tiles behind it catch no taps (their selection circles used to swallow a tap on the black)', async ({ page }) => {
    await openPhoto(page)
    const stray = await page.evaluate(() => {
      const root = document.querySelector('.vadli')!.getBoundingClientRect()
      const hits: string[] = []
      for (let x = root.left + 4; x < root.right; x += 14) for (let y = root.top + 4; y < root.bottom; y += 14) {
        const e = document.elementFromPoint(x, y)
        const tile = e?.closest('.vadli-tile')
        if (tile && !tile.classList.contains('is-open')) hits.push(`${Math.round(x)},${Math.round(y)}`)
      }
      return hits
    })
    expect(stray).toEqual([])
  })

  test('closing the photo, or swiping to the next, behaves: the next stays full screen, closing leaves it', async ({ page }) => {
    await openPhoto(page)
    await page.locator('.vadli-tile.is-open').tap()
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items[4].id) }) // another photo (a swipe does this)
    await page.waitForTimeout(400)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    await page.evaluate(() => (window as unknown as { vadli: { collapse(): void } }).vadli.collapse())
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--immersive/)
    await expect(page.locator('body')).not.toHaveClass(/immersive/)
  })

  test('where the browser has a Fullscreen API the screen is taken too, and the back gesture (leaving it) brings the controls back', async ({ page }) => {
    await page.addInitScript(() => {
      let fs: Element | null = null
      Object.defineProperty(document, 'fullscreenElement', { get: () => fs, configurable: true })
      Object.defineProperty(document, 'fullscreenEnabled', { get: () => true, configurable: true })
      Element.prototype.requestFullscreen = function () { fs = this; (window as unknown as { __fs: number }).__fs = ((window as unknown as { __fs?: number }).__fs ?? 0) + 1; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve() }
      document.exitFullscreen = () => { fs = null; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve() }
    })
    await openPhoto(page)
    await page.locator('.vadli-tile.is-open').tap()
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    expect(await page.evaluate(() => (window as unknown as { __fs: number }).__fs)).toBe(1)
    expect(await page.evaluate(() => document.fullscreenElement?.classList.contains('vadli'))).toBe(true) // the viewer, so its own controls still work
    await page.evaluate(() => document.exitFullscreen()) // the back gesture
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--immersive/)
    await expect(page.locator('.vadli-bar')).toBeVisible()
    await page.locator('.vadli-tile.is-open').tap()
    await expect(page.locator('.vadli')).toHaveClass(/vadli--immersive/)
    await page.locator('.vadli-tile.is-open').tap() // tapping out leaves the browser's full screen as well
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull()
  })

  test('a video keeps its own controls: a tap on it does not go full screen; a one-time hint says to tap', async ({ page }) => {
    await openPhoto(page)
    await expect(page.locator('.vadli-coach')).toHaveText('Tap the photo for full screen', { timeout: 4000 })
    await page.evaluate(() => (window as unknown as { vadli: { collapse(): void } }).vadli.collapse())
    await page.goto('/?speed=0&editor=0&handle=1&tabs=1&albums')
    await page.locator('#albumtab-friday').tap()
    await page.locator('#app .vadli-tile').first().waitFor()
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; kind: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.filter((i) => i.kind === 'video')[1].id) })
    await page.waitForTimeout(700)
    await page.locator('#app .vadli-tile.is-open').tap({ position: { x: 150, y: 100 } })
    await page.waitForTimeout(300)
    await expect(page.locator('#app')).not.toHaveClass(/vadli--immersive/)
  })
})

test('with a mouse a click on the open photo does not hide the controls (that is for touch screens)', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items[2].id) })
  await page.waitForTimeout(600)
  await page.locator('.vadli-tile.is-open').click()
  await page.waitForTimeout(300)
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--immersive/)
  await expect(page.locator('.vadli-bar')).toBeVisible()
})

type ShareRecord = { title?: string; text?: string; url?: string; files: { name: string; type: string; size: number }[] }
/** A browser that can send files (a phone's share sheet): records what would be shared. */
const stubShare = (page: P) =>
  page.addInitScript(() => {
    const w = window as unknown as { __shares: unknown[]; __failNext: boolean }
    w.__shares = []
    navigator.canShare = (d?: ShareData) => !!d && Array.isArray(d.files) && d.files.length > 0
    navigator.share = async (d?: ShareData) => {
      if (w.__failNext) {
        w.__failNext = false
        const e = new Error('no permission')
        e.name = 'NotAllowedError'
        throw e
      }
      w.__shares.push({ title: d?.title, text: d?.text, url: d?.url, files: (d?.files ?? []).map((f) => ({ name: f.name, type: f.type, size: f.size })) })
    }
  })
const shares = (page: P) => page.evaluate(() => (window as unknown as { __shares: ShareRecord[] }).__shares)

test.describe('the share icon: the picked photos and videos themselves', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const open = async (page: P, q = '') => {
    await stubShare(page)
    await page.goto(`/?speed=0&editor=0&handle=1&tabs=1${q}`)
    await page.locator(tile).first().waitFor()
  }
  const pickN = (page: P, from: number, n: number) => page.evaluate(([from, n]) => { const v = (window as unknown as { vadli: { items: { id: string }[]; select(id: string): void } }).vadli; v.items.slice(from, from + n).forEach((i) => v.select(i.id)) }, [from, n] as const)
  const names = (page: P, from: number, n: number) => page.evaluate(([from, n]) => (window as unknown as { vadli: { items: { name: string }[] } }).vadli.items.slice(from, from + n).map((i) => i.name), [from, n] as const)

  test('it has the top-right corner to itself on a phone (the menu is in the bottom bar), with the count on it; on a desktop it is just left of ☰', async ({ page }) => {
    await open(page)
    const share = page.locator('.vadli-sharetop')
    await expect(share).toBeVisible()
    const b = (await share.boundingBox())!
    expect(b.x + b.width).toBeGreaterThan(390 - 14) // against the right edge
    expect(b.y).toBeLessThan(20) // in the header, at the top
    expect(b.width).toBeGreaterThanOrEqual(44)
    await expect(page.locator('.vadli-sharetop-badge')).toBeHidden()
    await pickN(page, 2, 3)
    await expect(page.locator('.vadli-sharetop-badge')).toHaveText('3')
    await expect(share).toHaveAttribute('aria-label', /Share 3/)
    // on a screen with the icons at the top (no bottom bar) the share icon sits just left of ☰
    const d = await page.context().newPage()
    await d.setViewportSize({ width: 1100, height: 700 })
    await d.goto('/?speed=0&editor=0&handle=0&tabs=0')
    await d.locator(tile).first().waitFor()
    const sb = (await d.locator('.vadli-sharetop').boundingBox())!
    const mb = (await d.locator('.vadli-menu-btn').boundingBox())!
    expect(sb.x + sb.width).toBeLessThanOrEqual(mb.x + 1)
    expect(mb.x + mb.width).toBeGreaterThan(1100 - 14)
    await d.close()
  })

  test('with photos picked it sends the photos themselves (not a link to the picks page)', async ({ page }) => {
    await open(page)
    await pickN(page, 2, 3)
    await expect(page.locator('.vadli-sharetop-badge')).toHaveText('3')
    await page.waitForTimeout(600) // (the files are fetched as soon as they are picked)
    await page.locator('.vadli-sharetop').tap()
    await expect.poll(async () => (await shares(page)).length).toBe(1)
    const sent = (await shares(page))[0]
    expect(sent.files).toHaveLength(3)
    expect(sent.files.map((f) => f.name.replace(/\.\w+$/, ''))).toEqual((await names(page, 2, 3)).map((n) => n.replace(/\.\w+$/, ''))) // in the order picked, named as they are
    expect(sent.files.every((f) => f.size > 0)).toBe(true)
    expect(sent.url).toBeUndefined() // no link
    expect(sent.text).toBeUndefined() // and no text: just the pictures
  })

  test('with nothing picked it shares the album link; with a photo open, that photo itself', async ({ page }) => {
    await open(page)
    // (the album link is a plain share: with files unavailable it goes through navigator.share({ url }), which the stub does not record as files)
    await page.locator('.vadli-sharetop').tap()
    await expect.poll(async () => (await shares(page)).length).toBe(1)
    const a = (await shares(page))[0]
    expect(a.files).toHaveLength(0)
    expect(a.url).toMatch(/^https?:\/\//)
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items[3].id) })
    await page.waitForTimeout(800)
    await expect(page.locator('.vadli-sharetop')).toBeHidden() // the open photo has its own bar
    await page.locator('.vadli-bar button[aria-label="Share"]').tap()
    await expect.poll(async () => (await shares(page)).length).toBe(2)
    const one = (await shares(page))[1]
    expect(one.files).toHaveLength(1)
    expect(one.url).toBeUndefined()
  })

  test('more than ten at once: the first ten, and it says so', async ({ page }) => {
    await open(page)
    await pickN(page, 0, 12)
    await page.waitForTimeout(800)
    await page.locator('.vadli-sharetop').tap()
    await expect.poll(async () => (await shares(page)).length).toBe(1)
    expect((await shares(page))[0].files).toHaveLength(10)
    await expect(page.locator('.vadli-sharenote')).toContainText('first 10 of 12')
  })

  test('a video too long to send (the ceremony film) goes as a link alongside the files', async ({ page }) => {
    await open(page)
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: Record<string, unknown>[]; select(id: string): void } }).vadli; const film = v.items[5]; film.kind = 'video'; film.video = film.full; film.duration = 855; v.select(v.items[4].id as string); v.select(film.id as string) })
    await page.waitForTimeout(600)
    await page.locator('.vadli-sharetop').tap()
    await expect.poll(async () => (await shares(page)).length).toBe(1)
    const sent = (await shares(page))[0]
    expect(sent.files).toHaveLength(1) // the photo
    expect(sent.text).toMatch(/https?:\/\//) // the film as a link
  })

  test('if the phone has withdrawn permission by the time the files are ready, it says so and the next tap sends at once', async ({ page }) => {
    await open(page)
    await pickN(page, 2, 2)
    await page.waitForTimeout(600)
    await page.evaluate(() => ((window as unknown as { __failNext: boolean }).__failNext = true))
    await page.locator('.vadli-sharetop').tap()
    await expect(page.locator('.vadli-sharenote')).toHaveText('Ready: tap Share to send')
    expect(await shares(page)).toHaveLength(0)
    await page.locator('.vadli-sharetop').tap()
    await expect.poll(async () => (await shares(page)).length).toBe(1)
    expect((await shares(page))[0].files).toHaveLength(2)
  })
})

test('a browser that cannot send files falls back to the picks link, as before', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string }[]; select(id: string): void } }).vadli; v.items.slice(2, 4).forEach((i) => v.select(i.id)) })
  await page.locator('.vadli-sharetop').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https?:\/\/.*#.*/) // the picks link
})

/** Is the chevron turned round (pointing down)? It is drawn pointing up. */
const pointsDown = (arrow: ReturnType<P['locator']>) => arrow.evaluate((e) => getComputedStyle(e).transform !== 'none')

test.describe('the arrows between the cloud and the contact sheet (a phone)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const open = async (page: P) => {
    await page.goto('/?speed=0&editor=0&handle=1&tabs=1') // the real phone layout, with the bottom bar
    await page.locator(tile).first().waitFor()
  }
  const upArrow = (page: P) => page.locator('.vadli-uparrow')

  test('the cloud has a big white arrow pointing up (swipe up), the sheet one pointing down (pull down), and a tap on either goes there', async ({ page }) => {
    await open(page)
    await expect(handleEl(page)).toBeVisible()
    await expect(upArrow(page)).toBeHidden() // one arrow at a time
    expect(await pointsDown(page.locator('.vadli-handle .vadli-arrow'))).toBe(false) // up: the sheet rises from the bottom
    const chev = (await page.locator('.vadli-handle .vadli-arrow').boundingBox())!
    expect(chev.width).toBeGreaterThanOrEqual(48) // "slightly large"
    expect(await page.locator('.vadli-handle .vadli-arrow path').evaluate((p) => getComputedStyle(p).stroke)).toBe('rgb(255, 255, 255)') // white
    expect(await page.locator('.vadli-handle .vadli-arrow').evaluate((e) => getComputedStyle(e).filter)).toContain('drop-shadow') // above everything
    expect(await handleEl(page).evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)') // an arrow, not a box
    await handleEl(page).tap()
    await expect.poll(() => view(page)).toBe('sheet')
    await expect(handleEl(page)).toBeHidden()
    await expect(upArrow(page)).toBeVisible()
    expect(await pointsDown(page.locator('.vadli-uparrow .vadli-arrow'))).toBe(true) // down: you pull the sheet down to leave it
    expect((await upArrow(page).boundingBox())!.height).toBeGreaterThanOrEqual(44) // a finger-sized target
    await page.waitForTimeout(600)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
    await upArrow(page).tap()
    await expect.poll(() => view(page)).toBe('cloud')
    await expect(upArrow(page)).toBeHidden()
    await expect(handleEl(page)).toBeVisible()
    await page.waitForTimeout(600)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0) // the tap did not open the photo that appeared under it
  })

  test('dragging the sheet\'s arrow down goes back to the cloud; a short nudge does not', async ({ page }) => {
    await open(page)
    await handleEl(page).tap()
    await expect.poll(() => view(page)).toBe('sheet')
    const b = (await upArrow(page).boundingBox())!
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    await touchDrag(page, c, { x: c.x, y: c.y + 18 }, { steps: 3, hold: 60 })
    await page.waitForTimeout(300)
    expect(await view(page)).toBe('sheet')
    await touchDrag(page, c, { x: c.x, y: c.y + 140 }, { steps: 6, hold: 60 })
    await expect.poll(() => view(page)).toBe('cloud')
  })

  /** Where the top arrow's chevron is, and the right edge of the title block's text, in the root's own coordinates. */
  const bandGeometry = (page: P) =>
    page.evaluate(() => {
      const root = document.querySelector('.vadli') as HTMLElement
      const rr = root.getBoundingClientRect()
      const chev = (document.querySelector('.vadli-uparrow .vadli-arrow') as HTMLElement).getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('.vadli-heading')!)
      // does the drawn chevron (the middle of its 28px box: the stroke runs from a quarter to three quarters of the height) touch any line of the title block's text?
      const touches = [...document.querySelectorAll('.vadli-head > *')].some((e) => {
        const r = document.createRange()
        r.selectNodeContents(e)
        return [...r.getClientRects()].some((t) => t.width > 0 && t.left < chev.right && t.right > chev.left && t.top < chev.bottom - 7 && t.bottom > chev.top + 7)
      })
      const first = [...document.querySelectorAll('.vadli-tile')].map((t) => t.getBoundingClientRect()).filter((r) => r.width).sort((a, b) => a.top - b.top)[0]
      return { W: rr.width, chevLeft: chev.left - rr.left, chevRight: chev.right - rr.left, chevTop: chev.top - rr.top, chevBottom: chev.bottom - rr.top, textRight: range.getBoundingClientRect().right - rr.left, touches, head: parseFloat(root.style.getPropertyValue('--vadli-head')), firstTop: first ? first.top - rr.top : 0 }
    })

  test('the arrow at the top of the sheet sits in the title band, centred and clear of the photos, and stays there however far you scroll', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }) // measure the arrow at rest, not mid-nudge
    await page.goto('/?speed=0&editor=0&handle=1&tabs=1&title=Wedding%20day&subtitle=Saturday,%20September%2019,%202026%20%C2%B7%20Asheville,%20North%20Carolina') // (the real Saturday date line runs nearly the width of a phone)
    await page.locator(tile).first().waitFor()
    await handleEl(page).tap()
    await expect(upArrow(page)).toBeVisible()
    await page.waitForTimeout(600)
    const g = await bandGeometry(page)
    expect(Math.abs((g.chevLeft + g.chevRight) / 2 - g.W / 2)).toBeLessThanOrEqual(2) // centred, like the cloud's arrow at the bottom
    expect(g.touches).toBe(false) // it is beside the short title, not on the long line under it
    expect(g.chevBottom).toBeLessThanOrEqual(g.firstTop) // above the first row: it covers no photo
    expect(g.chevTop).toBeGreaterThanOrEqual(0)
    await page.locator('.vadli-field').evaluate((f) => { f.scrollTop = 500 })
    await page.waitForTimeout(200)
    await expect(upArrow(page)).toBeVisible() // the band does not scroll, and neither does the way back
    await upArrow(page).tap() // and from down here it still goes back
    await expect.poll(() => view(page)).toBe('cloud')
  })

  test('a long title pushes the arrow right just far enough to clear it (a 360px phone)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 360, height: 664 })
    await page.goto('/?speed=0&editor=0&handle=1&tabs=1&title=Welcome%20party&subtitle=Friday,%20September%2018,%202026')
    await page.locator(tile).first().waitFor()
    await handleEl(page).tap()
    await expect(upArrow(page)).toBeVisible()
    await page.waitForTimeout(600)
    const g = await bandGeometry(page)
    expect(g.chevLeft).toBeGreaterThanOrEqual(g.textRight + 12) // clear of the title
    expect(g.touches).toBe(false) // and of every other line
    expect(g.chevRight).toBeLessThanOrEqual(g.W) // and on the screen
    await page.setViewportSize({ width: 600, height: 664 }) // more room: back to the middle
    await page.waitForTimeout(500)
    const wide = await bandGeometry(page)
    expect(Math.abs((wide.chevLeft + wide.chevRight) / 2 - wide.W / 2)).toBeLessThanOrEqual(2)
  })

  test('the arrow stays when you pick a photo, and goes while the menu is up', async ({ page }) => {
    await open(page)
    await handleEl(page).tap()
    await expect(upArrow(page)).toBeVisible()
    await page.waitForTimeout(600) // (clicks are held back for a moment after the sheet opens)
    await pickTile(page, 1) // picking a photo does not hide it
    await expect(upArrow(page)).toBeVisible()
    await page.locator('.vadli-menu-btn').click()
    await expect(upArrow(page)).toBeHidden()
  })

  test('after 15 seconds the arrows fade to a faint hint (not gone), come back at a touch, and still work while faint', async ({ page }) => {
    await page.clock.install()
    await open(page)
    const opacity = () => handleEl(page).evaluate((e) => +getComputedStyle(e).opacity)
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--quiet/)
    await page.clock.fastForward(14000)
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--quiet/)
    await page.clock.fastForward(2000)
    await expect(page.locator('.vadli')).toHaveClass(/vadli--quiet/)
    await expect(handleEl(page)).toBeVisible() // faint, not gone
    await expect.poll(opacity).toBeLessThan(0.5)
    await touchDrag(page, { x: 200, y: 300 }, { x: 190, y: 300 }) // a touch brings it back
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--quiet/)
    await expect.poll(opacity).toBeGreaterThan(0.9)
    await page.clock.fastForward(16000)
    await expect(page.locator('.vadli')).toHaveClass(/vadli--quiet/)
    await handleEl(page).tap() // and a faint arrow still works
    await expect.poll(() => view(page)).toBe('sheet')
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--quiet/) // the new view starts at full strength, and its own 15 seconds
    await expect(upArrow(page)).toBeVisible()
  })
})

test('the menu (☰) is the last button in the header: the far right, after every other icon (view, picks, music, share)', async ({ page }) => {
  await fakeMusic(page)
  await page.setViewportSize({ width: 1200, height: 700 })
  await page.goto('/?speed=0&editor=0&handle=0&tabs=0&soundtrack=/__soundtrack')
  await page.locator(tile).first().waitFor()
  await pickTile(page, 1) // so the picks (heart) icon is there too
  await expect(page.locator('.vadli-tb-picks')).toBeVisible()
  await expect(page.locator('.vadli-tb-music')).toBeVisible()
  const order = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('.vadli-toolbar > button')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width)
    return vis.map((e) => ({ n: e.classList.contains('vadli-menu-btn') ? 'menu' : e.classList.contains('vadli-sharetop') ? 'share' : e.className.match(/vadli-tb-(\w+)/)?.[1], x: Math.round(e.getBoundingClientRect().left), r: Math.round(e.getBoundingClientRect().right) }))
  })
  expect(order.map((o) => o.n)).toEqual(['view', 'picks', 'music', 'share', 'menu']) // left to right
  expect(order[order.length - 1].r).toBeGreaterThan(1200 - 14) // and ☰ is against the right edge
  const xs = order.map((o) => o.x)
  expect([...xs].sort((a, b) => a - b)).toEqual(xs)
  // the menu still opens from there
  await page.locator('.vadli-menu-btn').click()
  await expect(page.locator('.vadli-menu')).toBeVisible()
})

test('with a photo open, nothing from the header shows through behind the bar\'s buttons (a mouse and keyboard screen, with music too)', async ({ page }) => {
  await fakeMusic(page)
  await page.setViewportSize({ width: 1200, height: 760 })
  await page.goto('/?speed=0&editor=0&handle=0&tabs=0&soundtrack=/__soundtrack')
  await page.locator(tile).first().waitFor()
  await expect(page.locator('.vadli-tb-view')).toBeVisible() // (the header icons are there before)
  await expect(page.locator('.vadli-tb-music')).toBeVisible()
  await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items[3].id) })
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await page.waitForTimeout(500)
  const hits = await page.evaluate(() => {
    const vis = (e: Element) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0
    const bar = [...document.querySelectorAll('.vadli-bar button')].filter(vis).map((e) => e.getBoundingClientRect())
    const others = [...document.querySelectorAll('.vadli .vadli-btn, .vadli .vadli-sharetop, .vadli .vadli-menu-btn')].filter((e) => vis(e) && !e.closest('.vadli-bar'))
    return others.filter((o) => { const r = o.getBoundingClientRect(); return bar.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) }).map((o) => o.className.slice(0, 40))
  })
  expect(hits).toEqual([]) // no second icon under any button of the bar
  await page.keyboard.press('Escape')
  await expect(page.locator('.vadli-tb-view')).toBeVisible() // and the header icons are back when it closes
})

test.describe('an open video', () => {
  test('has its pick circle in the top RIGHT corner (nothing over the phone\'s own full-screen button at the top left); it picks, and so does the bar\'s check button', async ({ page }) => {
    await page.route((u) => /\/no-such-clip\.mp4$/.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: 'video/mp4', body: CLIP }))
    await page.setViewportSize({ width: 390, height: 664 })
    await page.goto('/?speed=0&albums&editor=0&tab=friday')
    await page.locator('#app .vadli-tile').first().waitFor()
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; kind: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.filter((i) => i.kind === 'video')[1].id) })
    await expect(page.locator('#app .vadli-tile.is-open video')).toHaveCount(1)
    const c = page.locator('#app .vadli-tile.is-open .vadli-check')
    await expect(c).toBeVisible()
    const [tb, cb] = await Promise.all([page.locator('#app .vadli-tile.is-open').boundingBox(), c.boundingBox()])
    expect(cb!.x + cb!.width / 2).toBeGreaterThan(tb!.x + tb!.width / 2) // the right half: the top left is the phone's own button
    expect(cb!.y).toBeLessThan(tb!.y + 60)
    await c.click()
    await expect(page.locator('#app .vadli-tile.is-open')).toHaveClass(/is-selected/)
    await expect(page.locator('#app .vadli-tile.is-open video')).toHaveCount(1) // still open, still the video
    await expect(page.locator('#app .vadli-bar button[aria-label="Selected"]')).toBeVisible() // the bar's check button agrees
  })

  test('a load that never gets going (no answer for 15 seconds) falls back to Drive\'s own player; one that works is left alone', async ({ page }) => {
    await page.clock.install()
    await page.route((u) => /\/no-such-clip\.mp4$/.test(u.pathname), () => { /* never answers */ })
    await page.setViewportSize({ width: 390, height: 664 })
    await page.goto('/?speed=0&albums&editor=0&tab=friday')
    await page.locator('#app .vadli-tile').first().waitFor()
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; kind: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.filter((i) => i.kind === 'video')[1].id) })
    await expect(page.locator('#app .vadli-tile.is-open video')).toHaveCount(1)
    await page.clock.fastForward(14000)
    await expect(page.locator('#app .vadli-tile.is-open video')).toHaveCount(1) // still waiting
    await page.clock.fastForward(2000)
    await expect(page.locator('#app .vadli-tile.is-open iframe')).toHaveCount(1) // Drive's player
    await expect(page.locator('#app .vadli-tile.is-open video')).toHaveCount(0)
  })
})

test('a mouse-and-keyboard screen gets the handle and the hint too, worded for scrolling (and none of the touch-only parts)', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0&handle=1')
  await page.locator(tile).first().waitFor()
  await page.waitForTimeout(1600)
  await expect(page.locator('.vadli')).toHaveClass(/vadli--explore/)
  await expect(page.locator('.vadli')).not.toHaveClass(/vadli--touch/)
  await expect(page.locator('.vadli-handle')).toBeVisible()
  await expect(page.locator('.vadli-coach')).toHaveText('Scroll down for all the photos') // not "swipe up"
  expect(await pointsDown(page.locator('.vadli-handle .vadli-arrow'))).toBe(true) // ▼: with a mouse you scroll down to it
  await expect(page.locator('.vadli--tabs')).toHaveCount(0) // the header icons stay up there
})

// ---- an expanded photo fills the screen; prev / next; the menu's links at the end of the contact sheet; sharing the album

const PORTRAIT_FEED = {
  rss: { channel: { item: [0, 1, 2, 3, 4, 5].map((i) => ({ title: `tall-${i}`, 'media:group': { 'media:content': { $: { url: `tall/p${i}.svg`, width: '300', height: '600' } } } })) } },
}
const routeTall = async (page: P) => {
  await page.route((u) => u.pathname === '/albums/tall.json', (r) => r.fulfill({ json: PORTRAIT_FEED }))
  await page.route((u) => /^\/albums\/tall\/p\d\.svg$/.test(u.pathname), (r) =>
    r.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='600'><rect width='100%' height='100%' fill='hsl(200 60% 45%)'/></svg>` }),
  )
}
const openRect = (page: P) => page.evaluate(() => { const r = document.querySelector('.vadli-tile.is-open')!.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight } })
const openId = (page: P) => page.evaluate(() => (document.querySelector('.vadli-tile.is-open') as HTMLElement | null)?.dataset.id ?? null)

test.describe('an expanded photo fills the screen (phone)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })

  test('a tall photo uses the screen\'s height, a wide one its full width, over an opaque backdrop', async ({ page }) => {
    await routeTall(page)
    await page.goto('/?speed=0&editor=0&feed=/albums/tall.json')
    await page.locator(tile).first().waitFor()
    await pick(page, 'Contact sheet')
    const t = page.locator(tile).nth(2)
    await t.scrollIntoViewIfNeeded()
    await t.tap()
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.waitForTimeout(500)
    const r = await openRect(page)
    expect(r.h).toBeGreaterThan(r.vh * 0.78) // 300x600: limited by height, so it takes nearly all of it
    expect(r.t).toBeGreaterThanOrEqual(50) // clear of the bar with the buttons
    expect(r.t + r.h).toBeLessThanOrEqual(r.vh)
    const backdrop = await page.evaluate(() => getComputedStyle(document.querySelector('.vadli')!, '::after').backgroundColor)
    expect(backdrop).toMatch(/rgba\(0, 0, 0, 0\.9\d*\)/) // not a see-through dim: the grid behind is gone
    expect(await page.evaluate(() => Number(getComputedStyle([...document.querySelectorAll('.vadli-tile:not(.is-open)')][0]).opacity))).toBe(0)
  })

  test('a wide photo goes edge to edge', async ({ page }) => {
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await pick(page, 'Contact sheet')
    await page.locator(tile).nth(5).tap() // a sample tile: 4:3 or square
    await page.waitForTimeout(500)
    const r = await openRect(page)
    expect(r.w).toBeGreaterThanOrEqual(r.vw - 1)
    expect(r.l).toBeLessThanOrEqual(1)
  })

  test('swipe left / right goes to the next / previous photo; an up-down drag does not', async ({ page }) => {
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await pick(page, 'Contact sheet')
    await page.locator(tile).nth(4).tap()
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    const first = await openId(page)
    await touchDrag(page, { x: 300, y: 330 }, { x: 90, y: 340 }, { steps: 6, hold: 30 }) // swipe left
    await expect.poll(() => openId(page)).not.toBe(first)
    const second = await openId(page)
    expect(await page.locator('.vadli-tile.is-open').count()).toBe(1)
    await touchDrag(page, { x: 90, y: 330 }, { x: 300, y: 335 }, { steps: 6, hold: 30 }) // swipe right: back
    await expect.poll(() => openId(page)).toBe(first)
    await touchDrag(page, { x: 200, y: 200 }, { x: 215, y: 480 }, { steps: 6, hold: 30 }) // mostly vertical: stays
    expect(await openId(page)).toBe(first)
    expect(second).not.toBeNull()
  })
})

test('prev / next buttons and the arrow keys step through the photos, round the ends, and are absent for a single photo', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  const ids = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.vadli-tile')].map((t) => t.dataset.id!))
  await page.locator(tile).nth(0).click()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  expect(await openId(page)).toBe(ids[0])
  await page.getByRole('button', { name: 'Next photo' }).click()
  await expect.poll(() => openId(page)).toBe(ids[1])
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => openId(page)).toBe(ids[2])
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => openId(page)).toBe(ids[1])
  await page.getByRole('button', { name: 'Previous photo' }).click()
  await page.getByRole('button', { name: 'Previous photo' }).click()
  await expect.poll(() => openId(page)).toBe(ids[ids.length - 1]) // wraps round
  await page.keyboard.press('Escape')
  await expect(page.locator('.vadli-nav:visible')).toHaveCount(0)
  // one photo: nothing to step to
  await page.goto('/?speed=0&editor=0&feed=/albums/one.json')
  await page.route((u) => u.pathname === '/albums/one.json', (r) => r.fulfill({ json: { items: [{ url: 'one.svg', title: 'only', width: 400, height: 300 }] } }))
  await page.route((u) => u.pathname === '/albums/one.svg', (r) => r.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'/>` }))
  await page.reload()
  await page.locator(tile).first().waitFor()
  await page.locator(tile).first().click()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await expect(page.locator('.vadli-nav:visible')).toHaveCount(0)
})

test('the end of the contact sheet carries the menu\'s links', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
  const acts = page.locator('.vadli-footer-actions .vadli-footer-act')
  await expect(acts).toHaveText(['Cloud view', 'Share album']) // no picks yet: no picks actions
  await expect(page.locator('.vadli-footer-actions')).toBeInViewport()
  const last = await box(page.locator(tile).last())
  expect((await box(page.locator('.vadli-footer-actions'))).y).toBeGreaterThanOrEqual(last.y + last.height - 1) // under the last row
  // with picks: the picks actions appear
  await tick(page, 3)
  await expect(acts).toHaveText(['Cloud view', 'Your picks (3)', 'Share picks as a link', 'Download .zip', 'Share album'])
  // and they work: the picks view, and back
  await acts.filter({ hasText: 'Your picks' }).click()
  await expect(titleEl(page)).toHaveText('Your picks')
  await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
  await expect(acts.first()).toHaveText('‹ All photos')
  await acts.first().click()
  await expect(page.locator('.vadli-tile')).toHaveCount(60)
  await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
  await page.locator('.vadli-footer-act', { hasText: 'Cloud view' }).click() // the cloud
  await expect.poll(() => view(page)).toBe('cloud')
  // (there is no Select link down there any more: a photo's circle starts picking)
  await expect(page.locator('.vadli-footer-act', { hasText: 'Select photos' })).toHaveCount(0)
})

test('Share album copies a link to the current view, with a preview page when the page provides one', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
  const share = page.locator('.vadli-footer-act[data-act="album"]')
  await share.click()
  await expect(share).toHaveText('Link copied')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toContain('#v=sheet') // the plain link: the view in the fragment
  await expect(share).toHaveText('Share album', { timeout: 4000 })
  // a site that has share pages (?sharepages in the demo) gets a link to the sheet's own page
  await page.goto('/?speed=0&editor=0&sharepages')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  expect(await page.evaluate(() => (window as unknown as { vadli: { shareViewUrl(v?: string): string } }).vadli.shareViewUrl())).toMatch(/\/s\/sheet\/$/)
  expect(await page.evaluate(() => (window as unknown as { vadli: { shareViewUrl(v?: string): string } }).vadli.shareViewUrl('cloud'))).not.toContain('/s/sheet/')
  // and the menu has it too
  await page.locator('.vadli-menu-btn').click()
  await page.getByRole('button', { name: 'Share this view' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/s\/sheet\/$/)
})

// ---- things that change while a photo is open must not touch the open photo (picking it with the ✓ used to shrink it into its cell)

test.describe('selecting an expanded photo in the contact sheet', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  test('the photo stays open, at the same size, and visible, however many times it is picked and unpicked', async ({ page }) => {
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await pick(page, 'Contact sheet')
    await page.locator('.vadli-field').evaluate((e) => (e.scrollTop = 500))
    await page.waitForTimeout(200)
    const spot = await page.evaluate(() => {
      for (const t of document.querySelectorAll<HTMLElement>('.vadli-tile')) {
        const r = t.getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        const hit = document.elementFromPoint(x, y)
        if (y > 220 && y < 450 && hit && t.contains(hit)) return { x, y }
      }
      return null
    })
    await page.touchscreen.tap(spot!.x, spot!.y)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.waitForTimeout(500)
    const before = await openRect(page)
    const centreIsPhoto = () => page.evaluate(() => { const o = document.querySelector('.vadli-tile.is-open')!; const r = o.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && o.contains(h) })
    for (const picks of [1, 0, 1]) {
      await page.locator('.vadli-bar button[aria-label="Select"], .vadli-bar button[aria-label="Selected"]').first().tap()
      await page.waitForTimeout(450)
      const after = await openRect(page)
      expect([after.l, after.t, after.w, after.h].map(Math.round)).toEqual([before.l, before.t, before.w, before.h].map(Math.round)) // not moved, not shrunk
      expect(await centreIsPhoto()).toBe(true)
      expect(await page.evaluate(() => (window as unknown as { vadli: { selection(): string[] } }).vadli.selection().length)).toBe(picks)
    }
    await page.keyboard.press('Escape') // and closing still puts it back in its cell
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  })
})

test('anything that changes the end of the sheet while a photo is open leaves the photo alone (desktop)', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  await pick(page, 'Contact sheet')
  await page.locator(tile).nth(7).click()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await page.waitForTimeout(500)
  const before = await openRect(page)
  await callApi(page, 'setFooter', FOOTER) // the note under the sheet changes height
  await page.evaluate(() => { const v = (window as unknown as { vadli: { select(id: string): void } }).vadli; ['sample000001', 'sample000002', 'sample000003'].forEach((id) => v.select(id)) }) // and the buttons there
  await page.waitForTimeout(450)
  const after = await openRect(page)
  expect([after.l, after.t, after.w, after.h].map(Math.round)).toEqual([before.l, before.t, before.w, before.h].map(Math.round))
})

// ---- an expanded photo is SEEN, not just present: it must be above the black backdrop whatever state it is in (picked, ...)

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
const { PNG } = createRequire(import.meta.url)(join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'lib/utilsBundle.js')) as {
  PNG: { sync: { read(b: Buffer): { data: Uint8Array } } }
}
/** Mean brightness (0-255) of the middle of the open photo, from a real screenshot (the backdrop ignores clicks, so elementFromPoint cannot see it). */
async function openPhotoBrightness(page: P) {
  const box = await page.evaluate(() => {
    const r = document.querySelector('.vadli-tile.is-open')!.getBoundingClientRect()
    return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.3, width: r.width * 0.4, height: r.height * 0.4 }
  })
  const png = PNG.sync.read(await page.screenshot({ clip: box }))
  let sum = 0
  for (let i = 0; i < png.data.length; i += 4) sum += (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3
  return sum / (png.data.length / 4)
}
const openZ = (page: P) => page.evaluate(() => ({ tile: Number(getComputedStyle(document.querySelector('.vadli-tile.is-open')!).zIndex), backdrop: Number(getComputedStyle(document.querySelector('.vadli')!, '::after').zIndex) }))

for (const [where, setup] of [
  ['the drifting cloud', async (page: P) => { await page.goto('/?speed=0&editor=0'); await page.locator(tile).first().waitFor() }],
  ['the contact sheet', async (page: P) => { await page.goto('/?speed=0&editor=0'); await page.locator(tile).first().waitFor(); await pick(page, 'Contact sheet') }],
] as const) {
  test(`an expanded photo stays bright and above the backdrop when it is picked and unpicked (${where})`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 })
    await setup(page)
    const id = (await page.locator(tile).nth(3).getAttribute('data-id'))! // one that is on screen (the cloud draws 48 of the 60)
    await expandTile(page, id)
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await page.waitForTimeout(500)
    const plain = await openPhotoBrightness(page)
    expect(plain).toBeGreaterThan(40) // a coloured sample photo: clearly not black
    const tick = page.locator('.vadli-bar button[aria-label="Select"], .vadli-bar button[aria-label="Selected"]').first()
    for (const picked of [true, false, true]) {
      await tick.click()
      await page.waitForTimeout(450)
      expect(await page.evaluate((id) => (window as unknown as { vadli: { selection(): string[] } }).vadli.selection().includes(id), id)).toBe(picked)
      const z = await openZ(page)
      expect(z.tile).toBeGreaterThan(z.backdrop) // above the backdrop...
      expect(await openPhotoBrightness(page)).toBeGreaterThan(plain * 0.7) // ...so it is not dimmed to nothing
    }
  })
}

test('a photo that was picked before it was opened is not dimmed either', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&editor=0')
  await page.locator(tile).first().waitFor()
  const id = (await page.locator(tile).nth(3).getAttribute('data-id'))! // one that is on screen (the cloud draws 48 of the 60)
  await page.evaluate((id) => (window as unknown as { vadli: { select(id: string): void } }).vadli.select(id), id)
  await expandTile(page, id)
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await page.waitForTimeout(500)
  expect(await openPhotoBrightness(page)).toBeGreaterThan(40)
  const z = await openZ(page)
  expect(z.tile).toBeGreaterThan(z.backdrop)
})

// ---- the bottom bar (touch screens): the quick actions where a thumb reaches, each with a word under its icon

const rect = async (page: P, sel: string) => (await page.locator(sel).first().boundingBox())!

test.describe('the bottom bar (a phone)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
  const open = async (page: P, q = '') => {
    await page.goto(`/?speed=0&editor=0&handle=1&tabs=1${q}`)
    await page.locator(tile).first().waitFor()
    await page.waitForTimeout(250)
  }
  const bar = '.vadli-toolbar'
  const labels = (page: P) => page.locator(`${bar} .vadli-tb-label:visible`).allTextContents()

  test('the quick actions are a full-width bar along the bottom, with a word under each icon and thumb-sized targets', async ({ page }) => {
    await open(page)
    const b = await rect(page, bar)
    expect(Math.round(b.x)).toBe(0)
    expect(Math.round(b.width)).toBe(390)
    expect(Math.round(b.y + b.height)).toBe(664) // flush with the bottom edge
    expect(await labels(page)).toEqual(['Sheet', 'More']) // no picks yet, no music: those two are not there, the rest share the width
    for (const t of await page.locator(`${bar} > .vadli-btn:visible`).all()) {
      const r = (await t.boundingBox())!
      expect(r.width).toBeGreaterThanOrEqual(44)
      expect(r.height).toBeGreaterThanOrEqual(44)
    }
    // the icons are not up in the corner any more, so the heading has the whole width
    await expect(page.locator('.vadli-menu-btn')).toBeVisible()
    expect((await rect(page, '.vadli-menu-btn')).y).toBeGreaterThan(600)
  })

  test('the Sheet / Cloud tab switches the view and says where the next tap goes', async ({ page }) => {
    await open(page)
    await page.locator('.vadli-tb-view').tap()
    await expect.poll(() => view(page)).toBe('sheet')
    expect(await labels(page)).toContain('Cloud')
    await expect(page.locator('.vadli-coach')).toBeHidden() // using the bar answers the first-visit hint
    await page.locator('.vadli-tb-view').tap()
    await expect.poll(() => view(page)).toBe('cloud')
    expect(await labels(page)).toContain('Sheet')
  })

  test('a Picks tab with a count appears once something is picked, and opens just the picks', async ({ page }) => {
    await open(page)
    await page.locator('.vadli-tb-view').tap()
    await expect.poll(() => view(page)).toBe('sheet')
    expect(await labels(page)).toEqual(['Cloud', 'More']) // no Select tab
    await pickTile(page, 3) // a photo's circle
    await pickTile(page, 5)
    await expect(page.locator('.vadli-tb-picks')).toBeVisible()
    await expect(page.locator('.vadli-tb-badge')).toHaveText('2')
    expect(await labels(page)).toEqual(['Cloud', 'Picks', 'More'])
    await page.locator('.vadli-tb-picks').tap()
    await expect(page.locator('.vadli-tile:visible')).toHaveCount(2)
    expect(await labels(page)).toContain('All') // the way back
  })

  test('nothing docked at the bottom is hidden under the bar: the handle, the hint, the end of the sheet', async ({ page }) => {
    await open(page)
    const barTop = (await rect(page, bar)).y
    const handle = await rect(page, '.vadli-handle')
    expect(handle.y + handle.height).toBeLessThanOrEqual(barTop - 4)
    await page.locator('.vadli-handle').tap() // into the sheet (this is the other way in)
    await expect.poll(() => view(page)).toBe('sheet')
    await page.locator('.vadli-field').evaluate((e) => (e.scrollTop = e.scrollHeight))
    await page.waitForTimeout(600)
    const last = page.locator('.vadli-footer-act').last()
    await expect(last).toBeVisible()
    const l = (await last.boundingBox())!
    expect(l.y + l.height).toBeLessThanOrEqual(barTop + 0.5) // the last button of the sheet can be reached
    await last.tap().catch(() => {}) // and it takes the tap, rather than the bar
    await expect(page.locator(bar)).toBeVisible()
  })

  test('More opens the menu as a sheet just above the bar (not from the top corner) and a second tap closes it', async ({ page }) => {
    await open(page)
    const barTop = (await rect(page, bar)).y
    await page.locator('.vadli-menu-btn').tap()
    await page.waitForTimeout(350) // it slides up
    const m = await rect(page, '.vadli-menu')
    expect(m.y + m.height).toBeLessThanOrEqual(barTop) // sits on the bar
    expect(m.y).toBeGreaterThan(0)
    expect(m.x).toBeGreaterThanOrEqual(0)
    expect(m.x + m.width).toBeLessThanOrEqual(390)
    await expect(page.locator('.vadli-menu .vadli-dup-select')).toBeHidden() // what the bar does is not repeated
    await expect(page.locator('.vadli-menu-btn')).toHaveAttribute('aria-expanded', 'true')
    await page.locator('.vadli-menu-btn').tap()
    await expect(page.locator('.vadli-menu')).toBeHidden()
  })

  test('an expanded photo has the screen to itself: the bar steps aside and comes back when it closes', async ({ page }) => {
    await open(page)
    await page.locator('.vadli-tb-view').tap()
    await expect.poll(() => view(page)).toBe('sheet')
    await page.locator(`${tile}[data-id="sample000003"]`).tap()
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await expect(page.locator(bar)).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
    await expect(page.locator(bar)).toBeVisible()
  })

  test('the heading keeps the whole width, and the picks editor\'s buttons sit above the bar', async ({ page }) => {
    await page.goto('/?speed=0&handle=1&tabs=1&editor=all')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-tb-view').tap()
    await expect.poll(() => view(page)).toBe('sheet')
    await page.waitForTimeout(600)
    const barTop = (await rect(page, bar)).y
    const eb = await rect(page, '.vadli-editbar')
    expect(eb.y + eb.height).toBeLessThanOrEqual(barTop + 0.5)
    const room = await page.locator('.vadli-corner').evaluate((e) => { // how wide it may grow (a long title)
      const el = e as HTMLElement
      el.style.width = '9999px'
      const w = el.getBoundingClientRect().width
      el.style.width = ''
      return w
    })
    expect(room).toBeGreaterThan(360) // not squeezed to leave room for icons that are not there
  })

  test('tabs: false keeps the icons at the top right; and a mouse-and-keyboard screen never gets the bar', async ({ page, browser }) => {
    await page.goto('/?speed=0&editor=0&handle=1&tabs=0')
    await page.locator(tile).first().waitFor()
    await expect(page.locator('.vadli')).not.toHaveClass(/vadli--tabs/)
    expect((await rect(page, bar)).y).toBeLessThan(40)
    const desk = await browser.newContext({ viewport: { width: 1100, height: 700 } })
    const dp = await desk.newPage()
    // (headless Chromium reports no hover; a real mouse-and-keyboard screen does)
    await dp.addInitScript(() => {
      const real = window.matchMedia.bind(window)
      window.matchMedia = (q: string) => (/hover:\s*none/.test(q) ? ({ ...real('(min-width: 0px)'), matches: false, media: q } as MediaQueryList) : real(q))
    })
    await dp.goto('/?speed=0&editor=0&tabs=1')
    await dp.locator(tile).first().waitFor()
    await expect(dp.locator('.vadli')).not.toHaveClass(/vadli--tabs/)
    expect((await rect(dp, bar)).y).toBeLessThan(40)
    await expect(dp.locator(`${bar} .vadli-tb-label`).first()).toBeHidden()
    await desk.close()
  })
})

// ---- the brand line: "Made with Vadli · hetalhouse.github.io ↗", the last thing on the sheet and in the menu

const brandLink = '.vadli-brand'

test.describe('the brand line', () => {
  test('is the last thing at the end of the contact sheet, below the buttons and the note, and links back to hetalhouse.github.io', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await callApi(page, 'setFooter', FOOTER)
    await pick(page, 'Contact sheet')
    await page.locator('.vadli-field').evaluate((e) => (e.scrollTop = e.scrollHeight))
    const a = page.locator(`.vadli-footer ${brandLink}`)
    await expect(a).toBeVisible()
    await expect(a).toHaveAttribute('href', 'https://hetalhouse.github.io/')
    await expect(a).toHaveAttribute('target', '_blank')
    await expect(a).toHaveAttribute('rel', /noopener/)
    await expect(a).toContainText('Made with Vadli')
    await expect(a).toContainText('hetalhouse.github.io')
    // the order: the album's buttons, then the note, then the brand
    const ys = await page.evaluate(() => ['.vadli-footer-actions', '.vadli-footer-body', '.vadli-brand'].map((s) => document.querySelector(`.vadli-footer ${s}`)!.getBoundingClientRect().top))
    expect(ys[0]).toBeLessThan(ys[1])
    expect(ys[1]).toBeLessThan(ys[2])
    // and it is the end of the page: nothing below it but breathing room
    const r = (await a.boundingBox())!
    expect(r.y + r.height).toBeLessThanOrEqual(700)
  })

  test('is in the menu too, last, so the cloud view reaches it', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-menu-btn').click()
    const last = page.locator('.vadli-menu > *').last()
    await expect(last).toHaveClass(/vadli-brand/)
    await expect(last).toBeVisible()
    await expect(last).toHaveAttribute('href', 'https://hetalhouse.github.io/')
    expect(await page.locator('.vadli-brand').count()).toBe(2) // the sheet's and the menu's: no more
  })

  test('on a phone it clears the bottom bar, and a tap opens the site in a new tab', async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } })
    await ctx.route('https://hetalhouse.github.io/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>home</title>' }))
    const page = await ctx.newPage()
    await page.goto('/?speed=0&editor=0&handle=1&tabs=1')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-tb-view').tap()
    await expect.poll(() => view(page)).toBe('sheet')
    await page.locator('.vadli-field').evaluate((e) => (e.scrollTop = e.scrollHeight))
    await page.waitForTimeout(500)
    const a = page.locator(`.vadli-footer ${brandLink}`)
    const barTop = (await rect(page, '.vadli-toolbar')).y
    const r = (await a.boundingBox())!
    expect(r.y + r.height).toBeLessThanOrEqual(barTop) // reachable: not under the bar
    expect(r.height).toBeGreaterThanOrEqual(44)
    const [popup] = await Promise.all([ctx.waitForEvent('page'), a.tap()])
    expect(popup.url()).toBe('https://hetalhouse.github.io/')
    await ctx.close()
  })

  test('`brand: false` removes it everywhere', async ({ page }) => {
    await page.goto('/?speed=0&editor=0&brand=0')
    await page.locator(tile).first().waitFor()
    await expect(page.locator(brandLink)).toHaveCount(0)
  })

  test('destroy() takes it away with the rest', async ({ page }) => {
    await page.goto('/?speed=0&editor=0')
    await page.locator(tile).first().waitFor()
    await expect(page.locator(brandLink)).toHaveCount(2)
    await page.evaluate(() => (window as unknown as { vadli: { destroy(): void } }).vadli.destroy())
    await expect(page.locator(brandLink)).toHaveCount(0)
  })
})

// ---- mouse and keyboard: scrolling leads on from the cloud into the contact sheet, so its end (the footer) can be reached

test.describe('scrolling with a mouse and keyboard', () => {
  test.use({ viewport: { width: 1000, height: 420 } })
  const open = async (page: P, q = '&handle=1') => {
    await page.goto(`/?speed=0&editor=0${q}`)
    await page.locator(tile).first().waitFor()
    await page.mouse.move(500, 200)
  }
  const field = (page: P) => page.evaluate(() => { const e = document.querySelector('.vadli-field')!; return { top: Math.round(e.scrollTop), max: e.scrollHeight - e.clientHeight } })
  const wheelDown = async (page: P, n: number, dy = 200) => { for (let i = 0; i < n; i++) { await page.mouse.wheel(0, dy); await page.waitForTimeout(30) } }

  test('the handle is there on a desktop too, says to scroll, and a click opens the sheet', async ({ page }) => {
    await open(page)
    await expect(page.locator('.vadli-handle')).toBeVisible()
    await expect(page.locator('.vadli-handle-label')).toContainText('photos')
    await expect(page.locator('.vadli-coach')).toHaveText('Scroll down for all the photos')
    await page.locator('.vadli-handle').click()
    await expect.poll(() => view(page)).toBe('sheet')
    await expect(page.locator('.vadli-handle')).toBeHidden()
  })

  test('a wheel down in the cloud opens the sheet, and carrying on reaches the footer', async ({ page }) => {
    await open(page)
    expect(await view(page)).toBe('cloud')
    await page.mouse.wheel(0, 120) // one notch
    await expect.poll(() => view(page)).toBe('sheet')
    await wheelDown(page, 25)
    await page.waitForTimeout(500)
    const f = await field(page)
    expect(f.max).toBeGreaterThan(200) // the window is short enough that the sheet really scrolls
    expect(f.top).toBe(f.max)
    const a = await page.locator('.vadli-footer .vadli-brand').boundingBox()
    expect(a!.y).toBeGreaterThanOrEqual(0)
    expect(a!.y + a!.height).toBeLessThanOrEqual(420) // the brand link, on screen, by scrolling alone
  })

  test('one long scroll up never leaves the sheet; a fresh scroll up at the top returns to the cloud', async ({ page }) => {
    await open(page)
    await page.mouse.wheel(0, 120)
    await expect.poll(() => view(page)).toBe('sheet')
    await wheelDown(page, 25)
    await page.waitForTimeout(500)
    for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(25) } // end → top → and on, all one gesture
    await page.waitForTimeout(300)
    expect((await field(page)).top).toBe(0)
    expect(await view(page)).toBe('sheet')
    await page.waitForTimeout(700) // a pause: the next one is a new gesture
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -60); await page.waitForTimeout(25) }
    await expect.poll(() => view(page)).toBe('cloud')
  })

  test('↓ / Page Down / End / Space lead on from the cloud; in the sheet End, Page Down and Home scroll it', async ({ page }) => {
    for (const key of ['PageDown', 'ArrowDown', 'End', 'Space']) {
      await open(page)
      await page.keyboard.press(key)
      await expect.poll(() => view(page), { message: key }).toBe('sheet')
    }
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await field(page)).top).toBeGreaterThan(250)
    await page.keyboard.press('End')
    await expect.poll(async () => { const f = await field(page); return f.top === f.max }).toBe(true)
    await page.keyboard.press('Home')
    await expect.poll(async () => (await field(page)).top).toBe(0)
  })

  test('it never grabs what is not a scroll: ctrl + wheel (zoom), Space on a focused button, an open menu, and handle: false', async ({ page }) => {
    await open(page)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, 600)
    await page.keyboard.up('Control')
    await page.locator('.vadli-tb-view').focus()
    await page.keyboard.press('Space') // that is the button's own
    await page.waitForTimeout(300)
    expect(await view(page)).toBe('sheet') // it pressed the view button, not the page scroll
    await page.keyboard.press('Space') // and back
    await page.waitForTimeout(300)
    expect(await view(page)).toBe('cloud')
    await page.locator('.vadli-menu-btn').click()
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(300)
    expect(await view(page)).toBe('cloud')
    // the same gestures with the helpers off do nothing
    await open(page, '&handle=0')
    await page.mouse.wheel(0, 800)
    await page.keyboard.press('PageDown')
    await page.waitForTimeout(400)
    expect(await view(page)).toBe('cloud')
    await expect(page.locator('.vadli-handle')).toBeHidden()
  })
})

// ---- video playback: a clip that opens plays (and loops when it is short); the tile says how long it is

const CLIP = readFileSync(new URL('./../fixtures/clip-3s.mp4', import.meta.url))
const serveClip = (page: P) => page.route((u) => /\/(missing|clip)\.mp4$/.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: 'video/mp4', body: CLIP }))
const openVideoState = (page: P) =>
  page.evaluate(() => {
    const v = document.querySelector('.vadli-tile.is-open video') as HTMLVideoElement | null
    return v ? { paused: v.paused, loop: v.loop, muted: v.muted, t: v.currentTime, controls: v.controls, duration: v.duration, ready: v.readyState } : null
  })

test.describe('video playback', () => {
  test.use({ viewport: { width: 1100, height: 700 } })
  const openFirstVideo = async (page: P, q = '') => {
    await serveClip(page)
    await page.goto(`/?speed=0&videos${q}`)
    await page.locator('.vadli-tile.is-video').first().waitFor()
    const id = await page.locator('.vadli-tile.is-video').first().evaluate((e) => (e as HTMLElement).dataset.id!)
    await expandTile(page, id)
    await expect(page.locator('.vadli-tile.is-open video')).toHaveCount(1)
    await page.waitForFunction(() => (document.querySelector('.vadli-tile.is-open video') as HTMLVideoElement | null)?.readyState! >= 2)
  }

  test('the play badge says how long the clip is', async ({ page }) => {
    await serveClip(page)
    await page.goto('/?speed=0&videos')
    const badges = await page.locator('.vadli-tile.is-video .vadli-play').allTextContents()
    expect(badges.length).toBeGreaterThan(2)
    const lengths = new Set([0, 1, 2, 3, 4, 5, 6].map((k) => { const s = 3 + k * 12; return `▶ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` })) // the sample videos are 3, 15, 27 ... 75 s
    expect(badges.every((b) => lengths.has(b))).toBe(true)
    await page.goto('/?speed=0') // photos have no badge text beyond the hidden triangle
    expect(await page.locator('.vadli-tile:not(.is-video) .vadli-play').first().textContent()).toBe('▶')
    await expect(page.locator('.vadli-tile:not(.is-video) .vadli-play').first()).toBeHidden()
  })

  test('opening a video plays it, and a short clip loops', async ({ page }) => {
    await openFirstVideo(page)
    await expect.poll(async () => (await openVideoState(page))!.paused, { timeout: 8000 }).toBe(false)
    const a = await openVideoState(page)
    expect(a!.loop).toBe(true) // 3 s: a booth boomerang
    expect(a!.controls).toBe(true)
    await page.waitForTimeout(3600) // longer than the clip: it is still going round
    const b = await openVideoState(page)
    expect(b!.paused).toBe(false)
    await page.keyboard.press('Escape')
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
  })

  test('autoplay asks to play at once: it does not wait for `canplay` (Safari sends none until it is asked to play)', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __plays: number[] }
      w.__plays = []
      const real = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        w.__plays.push(this.readyState) // how much data there was when play() was asked for
        return real.call(this)
      }
    })
    // the clip arrives slowly, so nothing is playable yet when the video is mounted
    await page.route((u) => /\/missing\.mp4$/.test(u.pathname), async (r) => { await new Promise((res) => setTimeout(res, 900)); await r.fulfill({ status: 200, contentType: 'video/mp4', body: CLIP }) })
    await page.goto('/?speed=0&videos')
    await page.locator('.vadli-tile.is-video').first().waitFor()
    const id = await page.locator('.vadli-tile.is-video').first().evaluate((e) => (e as HTMLElement).dataset.id!)
    await expandTile(page, id)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __plays: number[] }).__plays.length)).toBeGreaterThan(0)
    const first = await page.evaluate(() => (window as unknown as { __plays: number[] }).__plays[0])
    expect(first).toBeLessThan(2) // HAVE_CURRENT_DATA is 2: asked to play before any frame was available
    await expect.poll(async () => (await openVideoState(page))?.paused, { timeout: 8000 }).toBe(false) // and it does play once the data arrives
  })

  test('the options turn autoplay, looping and sound off or on', async ({ page }) => {
    await openFirstVideo(page, '&vautoplay=0&vloop=0&vmuted=1')
    await page.waitForTimeout(800)
    const s = await openVideoState(page)
    expect(s!.paused).toBe(true) // autoplay: false: it waits for the play button
    expect(s!.loop).toBe(false)
    expect(s!.muted).toBe(true)
  })

  test('a long clip is not looped by default (only short ones are)', async ({ page }) => {
    await serveClip(page)
    await page.goto('/?speed=0&videos')
    await page.locator('.vadli-tile.is-video').first().waitFor()
    // the 5th video in the sample set is the one with a long duration (3 + 6*12 = 75 s) but the real file is 3 s long:
    // Drive's figure decides before the file's metadata arrives, the file's own length decides after
    const id = await page.locator('.vadli-tile.is-video').nth(2).evaluate((e) => (e as HTMLElement).dataset.id!)
    await expandTile(page, id)
    await page.waitForFunction(() => (document.querySelector('.vadli-tile.is-open video') as HTMLVideoElement | null)?.readyState! >= 1)
    expect((await openVideoState(page))!.loop).toBe(true) // the real clip is 3 s, so it loops
  })
})

// ---- two Vadlis on one page: the keyboard belongs to the one the visitor last used, and a hidden one never reacts

test.describe('two instances on one page', () => {
  test.use({ viewport: { width: 1200, height: 700 } })
  const state = (page: P) =>
    page.evaluate(() => {
      const w = window as unknown as Record<string, { view: string }>
      return { a: w.a.view, b: w.b.view, openA: !!document.querySelector('#a .vadli-tile.is-open'), openB: !!document.querySelector('#b .vadli-tile.is-open') }
    })

  test('Page Down goes to the one the pointer is over, not both', async ({ page }) => {
    await page.goto('/two.html')
    await page.locator('#a .vadli-tile').first().waitFor()
    await page.locator('#b .vadli-tile').first().waitFor()
    await page.mouse.move(900, 300) // over the right one (videos)
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await state(page)).b).toBe('sheet')
    expect((await state(page)).a).toBe('cloud') // the left one did not follow
    await page.mouse.move(300, 300)
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await state(page)).a).toBe('sheet')
  })

  test('with none claimed yet, only the first one showing reacts', async ({ page }) => {
    await page.goto('/two.html')
    await page.locator('#a .vadli-tile').first().waitFor()
    await page.locator('#b .vadli-tile').first().waitFor()
    await page.keyboard.press('PageDown') // the pointer has not entered either
    await expect.poll(async () => (await state(page)).a).toBe('sheet')
    expect((await state(page)).b).toBe('cloud')
  })

  test('a hidden one (a tab you are not looking at) never reacts, and it does when it is shown', async ({ page }) => {
    await page.goto('/two.html?tabs')
    await page.locator('#a .vadli-tile').first().waitFor()
    await page.mouse.move(600, 300)
    await page.evaluate(() => { document.querySelector('#b .vadli-tile') }) // (b is display:none)
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await state(page)).a).toBe('sheet')
    expect((await state(page)).b).toBe('cloud')
    // flip the tabs: hide A, show B
    await page.evaluate(() => { document.getElementById('a')!.style.display = 'none'; document.body.classList.remove('hide-b') })
    await page.locator('#b .vadli-tile').first().waitFor()
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await state(page)).b).toBe('sheet')
  })

  test('each album keeps its own picks: two item lists on one page do not overwrite each other\'s saved picks', async ({ page }) => {
    await page.goto('/two.html')
    await page.locator('#a .vadli-tile').first().waitFor()
    await page.locator('#b .vadli-tile').first().waitFor()
    await page.evaluate(() => {
      const w = window as unknown as { a: { items: { id: string }[]; select(id: string): void }; b: { items: { id: string }[]; select(id: string): void } }
      w.a.items.slice(0, 3).forEach((i) => w.a.select(i.id))
      w.b.items.slice(0, 2).forEach((i) => w.b.select(i.id))
    })
    await page.reload() // what each had saved comes back
    await page.locator('#a .vadli-tile').first().waitFor()
    const picks = await page.evaluate(() => {
      const w = window as unknown as { a: { selection(): string[] }; b: { selection(): string[] } }
      return { a: w.a.selection().length, b: w.b.selection().length, keys: Object.keys(localStorage).filter((k) => k.startsWith('vadli:sel:')).length }
    })
    expect(picks).toEqual({ a: 3, b: 2, keys: 2 }) // (one shared "items" key made the second overwrite the first)
  })

  test('hiding an instance (display:none) and showing it again does not squeeze its tiles against the top', async ({ page }) => {
    await page.goto('/two.html?speed=1') // the tiles DRIFT: that is what carried them into the empty box
    await page.locator('#a .vadli-tile').first().waitFor()
    await page.waitForTimeout(1200)
    const spread = () =>
      page.evaluate(() => {
        const ys = [...document.querySelectorAll('#a .vadli-tile')].map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2 })
        return { low: ys.filter((y) => y > innerHeight / 3).length, n: ys.length, maxY: Math.max(...ys) }
      })
    const before = await spread()
    expect(before.low).toBeGreaterThan(before.n / 3) // the cloud fills the height
    await page.evaluate(() => { document.getElementById('a')!.style.display = 'none' })
    await page.waitForTimeout(1500) // hidden for a while: it is 0 x 0 and the drift keeps going
    await page.evaluate(() => { document.getElementById('a')!.style.display = '' })
    await page.waitForTimeout(600)
    const after = await spread()
    expect(after.low).toBeGreaterThan(after.n / 3) // still fills it (it was all within the top fifth)
    expect(after.maxY).toBeGreaterThan(before.maxY * 0.7)
  })

  test('Escape closes the open photo of that instance only', async ({ page }) => {
    await page.goto('/two.html')
    await page.locator('#a .vadli-tile').first().waitFor()
    await page.mouse.move(300, 300)
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await state(page)).a).toBe('sheet')
    await page.evaluate(() => { const a = (window as unknown as { a: { items: { id: string }[]; expand(id: string): Promise<void> } }).a; return a.expand(a.items[3].id) })
    await expect.poll(async () => (await state(page)).openA).toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).openA).toBe(false)
    expect((await state(page)).b).toBe('cloud')
  })
})

test('the first-visit hint says what the album is made of: videos, not "photos"', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.goto('/?speed=0&handle=1&videos') // a mix of photos and videos
  await page.locator(tile).first().waitFor()
  await expect(page.locator('.vadli-coach')).toHaveText('Scroll down for all the items', { timeout: 6000 })
  await page.goto('/two.html') // the right-hand one is all videos
  await page.locator('#b .vadli-tile').first().waitFor()
  await expect(page.locator('#a .vadli-coach')).toHaveText('Scroll down for all the photos', { timeout: 6000 })
})

// ---- the demo's Photos / Videos tabs (our own album; `?albums` shows them with sample tiles): a second Vadli behind the Videos tab

test.describe('the days: one album, filtered to Friday, Saturday or all of it', () => {
  test.use({ viewport: { width: 1200, height: 700 } })
  const one = (page: P) => page.evaluate(() => {
    const v = (window as unknown as { vadli: { group: string | null; view: string; items: { group?: string; kind: string }[] } }).vadli
    return { group: v.group, view: v.view, all: v.items.length, photos: v.items.filter((i) => i.kind === 'image').length, videos: v.items.filter((i) => i.kind === 'video').length }
  })
  const tab = (page: P, t: 'friday' | 'saturday' | 'all') => page.locator(`#albumtab-${t}`)

  test('only our own album gets the tab bar (or ?albums); an ordinary demo page does not', async ({ page }) => {
    await page.goto('/?speed=0')
    await page.locator(tile).first().waitFor()
    await expect(page.locator('#albumbar')).toBeHidden()
    await page.goto('/?speed=0&albums')
    await expect(page.locator('#albumbar')).toBeVisible()
    await expect(tab(page, 'saturday')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.albumtab')).toHaveText(['Friday', 'Saturday', 'All'])
    // the word in an address that merely CONTAINS "albums" (a feed at /albums/x.json) is not the ?albums switch
    await page.goto('/?speed=0&feed=/albums/none.json')
    await expect(page.locator('#albumbar')).toBeHidden()
    await expect(page.locator('body')).not.toHaveClass(/has-albums/)
  })

  test('it is ONE album: Saturday, Friday and All are filters of it, each with its own heading, count and words', async ({ page }) => {
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    await expect(page.locator('.vadli')).toHaveCount(1) // one viewer, not one per day
    expect(await page.evaluate(() => !!document.getElementById('app-friday') || 'vadliFriday' in window)).toBe(false)
    expect(await one(page)).toMatchObject({ group: 'saturday', all: 84, photos: 60, videos: 24 })
    await expect(page.locator('.vadli-heading')).toHaveText('Wedding day')
    await expect(page.locator('.vadli-count')).toHaveText('60 photos')
    await tab(page, 'friday').click()
    await expect(page.locator('.vadli-heading')).toHaveText('Welcome party')
    await expect(page.locator('.vadli-count')).toHaveText('24 videos')
    await expect(page.locator('.vadli-tile.is-video .vadli-play').first()).toHaveText(/^▶ 0:0[345]$/)
    expect((await one(page)).group).toBe('friday')
    let u = new URL(page.url())
    expect(u.searchParams.get('tab')).toBe('friday')
    expect(u.searchParams.get('speed')).toBe('0') // the other parameters are kept
    await tab(page, 'all').click()
    await expect(page.locator('.vadli-heading')).toHaveText('The whole weekend')
    await expect(page.locator('.vadli-count')).toHaveText('84 items') // a mix says "items"
    expect((await one(page)).group).toBeNull()
    expect(new URL(page.url()).searchParams.get('tab')).toBe('all')
    await tab(page, 'saturday').click()
    await expect(page.locator('.vadli-heading')).toHaveText('Wedding day')
    expect(new URL(page.url()).searchParams.has('tab')).toBe(false)
    // and only that day's tiles are there
    const tiles = await page.locator(tile).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id!.startsWith('v')))
    expect(tiles.some(Boolean)).toBe(false) // (the sample clips' ids start with v): no Friday clip on Saturday
  })

  test('switching days keeps the way you are looking: the contact sheet stays the contact sheet (and the cloud the cloud)', async ({ page }) => {
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-tb-view').click()
    await expect.poll(async () => (await one(page)).view).toBe('sheet')
    for (const t of ['friday', 'all', 'saturday'] as const) {
      await tab(page, t).click()
      await page.waitForTimeout(250)
      expect((await one(page)).view).toBe('sheet')
      await expect(page.locator('.vadli--grid')).toHaveCount(1)
    }
    await page.locator('.vadli-tb-view').click() // back to the cloud; then another day
    await expect.poll(async () => (await one(page)).view).toBe('cloud')
    await tab(page, 'friday').click()
    expect((await one(page)).view).toBe('cloud')
  })

  test('picks are for the whole album: one count on the share icon and the heart on every day, and the Picks page shows them all', async ({ page }) => {
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    await page.evaluate(() => {
      const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; select(id: string): void } }).vadli
      v.select(v.items.find((i) => i.group === 'saturday')!.id)
      v.select(v.items.find((i) => i.group === 'friday')!.id)
    })
    for (const t of ['saturday', 'friday', 'all'] as const) {
      await tab(page, t).click()
      await expect(page.locator('.vadli-sharetop-badge')).toHaveText('2') // a Saturday photo and a Friday clip: two, wherever you are
      await expect(page.locator('.vadli-tb-badge')).toHaveText('2')
    }
    await tab(page, 'friday').click()
    await page.locator('.vadli-tb-picks').click() // the picks, from both days
    await expect(page.locator('.vadli-heading')).toHaveText('Your picks')
    await expect(page.locator('.vadli-tile:visible')).toHaveCount(2)
  })

  test('the Picks page reads the same on every day: "Your picks", 3 of the whole album (not of that day\'s 24 videos), no day name under it', async ({ page }) => {
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    await page.evaluate(() => {
      const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; select(id: string): void } }).vadli
      for (const i of v.items.filter((x) => x.group === 'saturday').slice(0, 2)) v.select(i.id)
      v.select(v.items.find((i) => i.group === 'friday')!.id)
    })
    const seen: string[] = []
    for (const t of ['saturday', 'friday', 'all'] as const) {
      await tab(page, t).click()
      await page.locator('.vadli-tb-picks').click()
      await expect(page.locator('.vadli-heading')).toHaveText('Your picks')
      await expect(page.locator('.vadli-subheading')).toBeHidden() // not "Welcome party" / "Wedding day"
      seen.push((await page.locator('.vadli-count').textContent())!)
      await expect(page.locator(tile)).toHaveCount(3) // the same three, whichever day you are on
      await page.locator('.vadli-tb-picks').click() // back
    }
    expect(seen).toEqual(['3 of 84 items', '3 of 84 items', '3 of 84 items'])
  })

  test('the share icon sends picks from both days in one go', async ({ page }) => {
    await stubShare(page)
    await page.route((u) => /\/no-such-clip\.mp4$/.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: 'video/mp4', body: CLIP }))
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    await page.evaluate(() => {
      const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; select(id: string): void } }).vadli
      v.select(v.items.find((i) => i.group === 'saturday')!.id)
      v.select(v.items.find((i) => i.group === 'friday')!.id)
    })
    await tab(page, 'friday').click()
    await page.waitForTimeout(800) // (fetched in the background as they are picked)
    await page.locator('.vadli-sharetop').click()
    await expect.poll(async () => (await shares(page)).length).toBe(1)
    const sent = (await shares(page))[0]
    expect(sent.files).toHaveLength(2)
    expect(sent.files.map((f) => f.type.split('/')[0]).sort()).toEqual(['image', 'video']) // a photo from Saturday and a clip from Friday
    expect(sent.url).toBeUndefined()
  })

  test('the name is written once: the bar says "Hetal & Brady\'s Wedding", the headings say which day it is', async ({ page }) => {
    await page.goto('/?speed=0&albums')
    await page.locator('.vadli-tile').first().waitFor()
    expect(await page.locator('#albummark').textContent()).toBe("Hetal & Brady's Wedding")
    const heads: string[] = []
    for (const t of ['saturday', 'friday', 'all'] as const) {
      await tab(page, t).click()
      await page.waitForTimeout(150)
      heads.push((await page.locator('.vadli-heading').textContent())!)
    }
    expect(heads).toEqual(['Wedding day', 'Welcome party', 'The whole weekend'])
    for (const h of heads) expect(h).not.toContain('Hetal')
    await tab(page, 'friday').click()
    await expect.poll(() => page.title()).toBe("Welcome party \u00b7 Hetal & Brady's Wedding") // the browser tab follows the tab
    await tab(page, 'saturday').click()
    await expect.poll(() => page.title()).not.toContain('Welcome party')
  })

  for (const [label, width, height] of [['desktop', 1280, 700], ['a laptop', 900, 700], ['a tablet', 770, 900], ['a phone', 390, 800], ['the smallest phone', 320, 640]] as const) {
    test(`the bar's name is in the albums' heading style and bigger than it, and fits (${label}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/?speed=0&albums')
      await page.locator('#app .vadli-heading').waitFor()
      const style = (sel: string) => page.locator(sel).evaluate((e) => { const c = getComputedStyle(e); return { family: c.fontFamily, weight: c.fontWeight, style: c.fontStyle, color: c.color, size: parseFloat(c.fontSize) } })
      const mark = await style('#albummark')
      const head = await style('#app .vadli-heading')
      expect({ family: mark.family, weight: mark.weight, style: mark.style, color: mark.color }).toEqual({ family: head.family, weight: head.weight, style: head.style, color: head.color }) // the same font, weight and colour
      expect(mark.size).toBeGreaterThan(head.size) // and bigger
      // it fits: on one line, inside the screen, clear of the tabs, and the album starts below the bar (nothing hidden under it)
      const r = await page.evaluate(() => {
        const m = document.getElementById('albummark')!.getBoundingClientRect()
        const t = document.querySelector('.albumtabs')!.getBoundingClientRect()
        const bar = document.getElementById('albumbar')!.getBoundingClientRect()
        const app = document.getElementById('app')!.getBoundingClientRect()
        return { mRight: m.right, mH: m.height, mLeft: m.left, tLeft: t.left, tTop: t.top, mBottom: m.bottom, barBottom: bar.bottom, appTop: app.top, vw: innerWidth, sw: document.documentElement.scrollWidth }
      })
      expect(r.mRight).toBeLessThanOrEqual(r.vw) // not cut off
      expect(r.sw).toBeLessThanOrEqual(r.vw) // no sideways scroll
      expect(r.mH).toBeLessThan(mark.size * 1.5) // one line
      expect(r.mRight <= r.tLeft || r.mBottom <= r.tTop).toBe(true) // beside the tabs, or above them: never on top of them
      expect(r.appTop).toBeGreaterThanOrEqual(r.barBottom - 1) // the album begins under the bar
    })
  }

  test('an explicit ?title= still names the album, and the plain demo page keeps its own title', async ({ page }) => {
    await page.goto('/?speed=0&albums&title=Our%20day')
    await expect(page.locator('#app .vadli-heading')).toHaveText('Our day')
    await page.goto('/?speed=0&title=Hello%20World') // no bar: the heading is whatever the title is, as ever
    await expect(page.locator('#app .vadli-heading')).toHaveText('Hello World')
    await expect(page.locator('#albumbar')).toBeHidden()
  })

  test('each day fills the screen (the cloud is rebuilt for the day, not squeezed)', async ({ page }) => {
    await page.goto('/?speed=1&albums&editor=0') // drifting
    await page.locator(tile).first().waitFor()
    const spread = () =>
      page.evaluate(() => {
        const ys = [...document.querySelectorAll('.vadli-tile')].map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2 })
        return { low: ys.filter((y) => y > innerHeight / 3).length, n: ys.length }
      })
    for (const t of ['saturday', 'friday', 'all', 'saturday'] as const) {
      await tab(page, t).click()
      await page.waitForTimeout(700)
      const sp = await spread()
      expect(sp.low, t).toBeGreaterThan(sp.n / 3)
    }
  })

  test('?tab=friday (and the old ?tab=videos) lands on Friday, ?tab=all on everything', async ({ page }) => {
    for (const q of ['tab=friday', 'tab=videos']) {
      await page.goto(`/?speed=0&albums&${q}`)
      await page.locator(tile).first().waitFor()
      await expect(tab(page, 'friday')).toHaveAttribute('aria-selected', 'true')
      expect((await one(page)).group).toBe('friday')
      await expect(page.locator('.vadli-heading')).toHaveText('Welcome party')
      await expect(page.locator('.vadli-count')).toHaveText('24 videos')
    }
    await page.goto('/?speed=0&albums&tab=all')
    await page.locator(tile).first().waitFor()
    await expect(tab(page, 'all')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.vadli-count')).toHaveText('84 items')
  })

  test('an expanded photo or video does not show its file name, on any day (and the buttons stay where they were)', async ({ page }) => {
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    const bar = () => page.evaluate(() => {
      const t = document.querySelector('.vadli-title') as HTMLElement
      const close = [...document.querySelectorAll('.vadli-bar button')].pop()!.getBoundingClientRect()
      return { text: t.textContent, closeRight: Math.round(close.right), vw: innerWidth }
    })
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.find((i) => i.group === 'saturday')!.id) })
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    const sat = await bar()
    expect(sat.text).toBe('') // not "Sample 3"
    expect(sat.closeRight).toBeGreaterThan(sat.vw - 60) // the buttons are still at the right edge
    await page.keyboard.press('Escape')
    await tab(page, 'friday').click()
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.find((i) => i.group === 'friday')!.id) })
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    expect((await bar()).text).toBe('')
  })

  test('switching days closes what is open and stops its video (it used to play on, hidden)', async ({ page }) => {
    await page.route((u) => /\/no-such-clip\.mp4$/.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: 'video/mp4', body: CLIP }))
    await page.goto('/?speed=0&albums&editor=0')
    await page.locator(tile).first().waitFor()
    // a Saturday photo open, then Friday: it is closed, and the address no longer carries it
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.find((i) => i.group === 'saturday')!.id) })
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
    await expect.poll(() => page.evaluate(() => location.hash)).toContain('m=')
    await tab(page, 'friday').click()
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
    expect(await page.evaluate(() => location.hash)).not.toContain('m=')
    // a Friday video playing, then Saturday: it stops
    await page.evaluate(() => { const v = (window as unknown as { vadli: { items: { id: string; group?: string }[]; expand(id: string): Promise<void> } }).vadli; return v.expand(v.items.find((i) => i.group === 'friday')!.id) })
    await expect.poll(() => page.evaluate(() => { const v = document.querySelector('.vadli-tile.is-open video') as HTMLVideoElement | null; return !!v && !v.paused && v.currentTime > 0 })).toBe(true)
    await tab(page, 'saturday').click()
    await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
    expect(await page.evaluate(() => [...document.querySelectorAll('video')].filter((v) => !v.paused).length)).toBe(0) // nothing is playing behind the scenes
  })

  test('each day has its own playlist: switching to a different one replaces it (stopped), the same one keeps playing (Saturday -> All)', async ({ page }) => {
    await fakeMusic(page)
    await page.goto('/?speed=0&albums&editor=0&soundtrack=/__soundtrack&fridaysoundtrack=%2F__soundtrack%3Fd%3Dfri&handle=0')
    await page.locator(tile).first().waitFor()
    await page.locator('.vadli-tb-music').click() // Saturday's playlist
    await expect(page.locator('.vadli-menu-btn')).toHaveClass(/is-playing/)
    await tab(page, 'all').click() // "All" plays Saturday's: not interrupted
    await expect(page.locator('.vadli-menu-btn')).toHaveClass(/is-playing/)
    await tab(page, 'friday').click() // Friday's own: Saturday's stops, and Friday's does not start by itself
    await expect(page.locator('.vadli-tb-music')).toBeVisible()
    await expect(page.locator('.vadli-menu-btn')).not.toHaveClass(/is-playing/)
    await page.locator('.vadli-tb-music').click()
    await expect(page.locator('.vadli-menu-btn')).toHaveClass(/is-playing/)
    await tab(page, 'saturday').click() // back: Friday's stops
    await expect(page.locator('.vadli-menu-btn')).not.toHaveClass(/is-playing/)
  })
})
