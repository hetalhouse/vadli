import { expect, test } from '@playwright/test'

const tile = '.vadli-tile'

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
  await page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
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
  await page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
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
  await page.evaluate(() => (document.querySelector('.vadli-tile') as HTMLElement).click())
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
  await page.goBack()
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(0)
})

test('videos get a play badge, a controllable player, and stop on close', async ({ page }) => {
  await page.goto('/?videos')
  const video = page.locator('.vadli-tile.is-video').first()
  await expect(video).toBeVisible()
  await expect(video.locator('.vadli-play')).toBeVisible()
  const id = await video.evaluate((e) => (e as HTMLElement).dataset.id!)
  await page.evaluate((id) => (document.querySelector(`[data-id="${id}"]`) as HTMLElement).click(), id)
  const open = page.locator('.vadli-tile.is-open')
  await expect(open.locator('video[controls]')).toHaveCount(1)
  // source 404s -> falls back to Drive's embedded player
  await expect(open.locator('iframe.vadli-video')).toHaveCount(1)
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
  await page.evaluate(() => (document.querySelector('.vadli-tile') as HTMLElement).click())
  await expect(page.locator('.vadli-tile.is-open')).toHaveCount(1)
})

// ---- selection

import { execFileSync } from 'node:child_process'

const tick = (page: import('@playwright/test').Page, n: number) =>
  page.evaluate((n) => {
    const ids: string[] = []
    const tiles = [...document.querySelectorAll<HTMLElement>('.vadli-tile')].slice(0, n)
    for (const t of tiles) {
      ;(t.querySelector('.vadli-check') as HTMLElement).click()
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
  await page.evaluate(() => (document.querySelector('.vadli-tile') as HTMLElement).click())
  const btn = page.locator('.vadli-bar .vadli-btn').first()
  await expect(btn).toHaveText('Select')
  await btn.click()
  await expect(btn).toHaveText('Selected ✓')
  await expect(page.locator('.vadli-sel-label')).toHaveText('Selected (1)')
  await btn.click()
  await expect(btn).toHaveText('Select')
})

test('View picks shows only the picks; Show all restores; Clear empties', async ({ page }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const ids = await tick(page, 4)
  await page.getByRole('button', { name: 'View picks' }).click()
  await expect(page.locator(tile)).toHaveCount(4)
  expect(await page.locator(tile).evaluateAll((e) => e.map((x) => (x as HTMLElement).dataset.id).sort())).toEqual([...ids].sort())
  await expect(page.locator('.vadli-sel-label')).toHaveText('Your picks (4)')
  await page.getByRole('button', { name: 'Show all' }).click()
  await expect(page.locator(tile)).toHaveCount(48)
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.locator('.vadli-tile.is-selected')).toHaveCount(0)
  await expect(page.locator('.vadli-sel')).not.toHaveClass(/is-on/)
})

test('Share picks: a friend sees only that subset, apart from their own picks, and can save it', async ({ page, browser }) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  const ids = await tick(page, 3)
  await page.getByRole('button', { name: 'Share picks' }).click()
  await expect(page.locator('.vadli-sel .vadli-note')).toHaveText('Link copied')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toContain('#s=')

  // A different person: separate browser storage.
  const friend = await (await browser.newContext()).newPage()
  await friend.goto(link)
  await friend.locator(tile).first().waitFor()
  await expect(friend.locator(tile)).toHaveCount(3)
  expect(await friend.locator(tile).evaluateAll((e) => e.map((x) => (x as HTMLElement).dataset.id).sort())).toEqual([...ids].sort())
  await expect(friend.locator('.vadli-sel-label')).toHaveText('Shared selection (3)')
  // Friend's own picks are untouched until they choose to save.
  expect(await friend.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vadli:sel:')) ?? 'x'))).toBeNull()
  await friend.getByRole('button', { name: 'Save to my picks' }).click()
  expect(await friend.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vadli:sel:'))!)!).length)).toBe(3)
  await friend.getByRole('button', { name: 'Show all' }).click()
  await expect(friend.locator(tile)).toHaveCount(48)
  await expect(friend).not.toHaveURL(/#s=/)
})

test('Download .zip produces a valid archive of the picks', async ({ page }, info) => {
  await page.goto('/')
  await page.locator(tile).first().waitFor()
  await tick(page, 3)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download .zip' }).click()])
  expect(dl.suggestedFilename()).toBe('vadli-picks.zip')
  const path = info.outputPath('picks.zip')
  await dl.saveAs(path)
  const out = execFileSync('unzip', ['-t', path]).toString()
  expect(out).toContain('No errors detected')
  expect(out.match(/testing:/g)).toHaveLength(3)
  await expect(page.locator('.vadli-sel .vadli-note')).toContainText('Zipped 3')
})
