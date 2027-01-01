import { expect, test, type Page, type Route } from '@playwright/test'

// The guest upload page (demo/upload.html), against a stand-in for the two things it talks to: the upload-slot service (the Apps Script, scripts/guest-upload.gs) and
// Google's resumable upload address. The real pair can only be proved once the script is deployed; this proves the page's side of the conversation.

const SERVICE = 'https://slots.example.test/exec'
const SESSION = 'https://upload.example.test/session/'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Range' }

interface Seen {
  starts: { name: string; size: number; type: string; from: string }[]
  puts: { url: string; range: string; bytes: number }[]
}

/** A stand-in for the service and Google: every slot is granted (unless `refuse` says otherwise), every chunk is taken. */
async function fakeGoogle(page: Page, opts: { refuse?: () => string | null } = {}): Promise<Seen> {
  const seen: Seen = { starts: [], puts: [] }
  let n = 0
  await page.route(SERVICE, async (r: Route) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS })
    const body = JSON.parse(r.request().postData() ?? '{}')
    const no = opts.refuse?.()
    if (no) return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: false, error: no }) })
    seen.starts.push({ name: body.name, size: body.size, type: body.type, from: body.from })
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, url: `${SESSION}${++n}` }) })
  })
  await page.route(`${SESSION}*`, async (r: Route) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS })
    const range = r.request().headers()['content-range'] ?? ''
    const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range)!
    seen.puts.push({ url: r.request().url(), range, bytes: r.request().postDataBuffer()?.length ?? 0 })
    const last = Number(m[2]) + 1 >= Number(m[3])
    return last
      ? r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{"id":"abc"}' })
      : r.fulfill({ status: 308, headers: { ...CORS, Range: `bytes=0-${m[2]}` }, body: '' })
  })
  return seen
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const photo = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG })

test.describe('the guest upload page', () => {
  test.use({ viewport: { width: 390, height: 780 } })

  test('a photo goes up: a slot is asked for, its bytes are sent to Google, and the guest is told it will be reviewed by Hetal and Brady', async ({ page }) => {
    const seen = await fakeGoogle(page)
    await page.goto(`/upload.html?upload=${encodeURIComponent(SERVICE)}`)
    await expect(page.locator('#closed')).toBeHidden()
    await page.locator('#from').fill('Priya & Sam')
    await expect(page.locator('#thanks')).toBeHidden()
    await page.locator('#files').setInputFiles(photo('IMG_0001.png'))
    await expect(page.locator('#list li.done')).toHaveCount(1)
    expect(seen.starts).toEqual([{ name: 'IMG_0001.png', size: PNG.length, type: 'image/png', from: 'Priya & Sam' }])
    expect(seen.puts).toHaveLength(1)
    expect(seen.puts[0].range).toBe(`bytes 0-${PNG.length - 1}/${PNG.length}`)
    expect(seen.puts[0].bytes).toBe(PNG.length)
    await expect(page.locator('#thanks')).toBeVisible()
    await expect(page.locator('#thanksText')).toHaveText('Your photo or video will be added to the collection once it has been reviewed by Hetal and Brady.')
    // several: plural wording
    await page.locator('#files').setInputFiles([photo('a.png'), photo('b.png')])
    await expect(page.locator('#list li.done')).toHaveCount(3)
    await expect(page.locator('#thanksText')).toHaveText('Your photos and videos will be added to the collection once they have been reviewed by Hetal and Brady.')
  })

  test('a big video goes up in 8 MB pieces, each in order, and the last one finishes it', async ({ page }) => {
    const seen = await fakeGoogle(page)
    await page.goto(`/upload.html?upload=${encodeURIComponent(SERVICE)}`)
    const size = 20 * 1024 * 1024
    await page.locator('#files').setInputFiles({ name: 'wedding-dance.mov', mimeType: 'video/quicktime', buffer: Buffer.alloc(size, 7) })
    await expect(page.locator('#list li.done')).toHaveCount(1, { timeout: 30000 })
    expect(seen.starts[0]).toMatchObject({ name: 'wedding-dance.mov', size, type: 'video/quicktime' })
    const chunk = 8 * 1024 * 1024
    expect(seen.puts.map((p) => p.range)).toEqual([`bytes 0-${chunk - 1}/${size}`, `bytes ${chunk}-${2 * chunk - 1}/${size}`, `bytes ${2 * chunk}-${size - 1}/${size}`])
    expect(seen.puts.map((p) => p.bytes)).toEqual([chunk, chunk, size - 2 * chunk])
    expect(new Set(seen.puts.map((p) => p.url)).size).toBe(1) // all to the one slot
  })

  test('things that are not photos or videos (and empty files) are turned away on the page, without asking the service', async ({ page }) => {
    const seen = await fakeGoogle(page)
    await page.goto(`/upload.html?upload=${encodeURIComponent(SERVICE)}`)
    await page.locator('#files').setInputFiles([{ name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') }, { name: 'empty.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) }])
    await expect(page.locator('#list li.rejected')).toHaveCount(2)
    await expect(page.locator('#list li').first()).toContainText('Only photos and videos')
    await expect(page.locator('#list li').nth(1)).toContainText('empty')
    expect(seen.starts).toHaveLength(0)
    await expect(page.locator('#thanks')).toBeHidden() // nothing arrived, so no thank-you
  })

  test('an iPhone photo whose type the browser does not know (HEIC) is accepted by its name', async ({ page }) => {
    const seen = await fakeGoogle(page)
    await page.goto(`/upload.html?upload=${encodeURIComponent(SERVICE)}`)
    await page.locator('#files').setInputFiles({ name: 'IMG_4821.HEIC', mimeType: '', buffer: PNG })
    await expect(page.locator('#list li.done')).toHaveCount(1)
    expect(seen.starts[0].name).toBe('IMG_4821.HEIC')
  })

  test('when the service says no, the file shows why and "Try again" works once it says yes', async ({ page }) => {
    let refuse: string | null = 'Lots of uploads today: please try again tomorrow'
    await fakeGoogle(page, { refuse: () => refuse })
    await page.goto(`/upload.html?upload=${encodeURIComponent(SERVICE)}`)
    await page.locator('#files').setInputFiles(photo('x.png'))
    await expect(page.locator('#list li.error')).toHaveCount(1)
    await expect(page.locator('#list li.error .status')).toHaveText('Lots of uploads today: please try again tomorrow')
    await expect(page.locator('#thanks')).toBeHidden()
    refuse = null
    await page.locator('#list li.error button').click()
    await expect(page.locator('#list li.done')).toHaveCount(1)
    await expect(page.locator('#thanks')).toBeVisible()
  })

  test('if some fail and some arrive, the thank-you says how many did not', async ({ page }) => {
    let calls = 0
    await fakeGoogle(page, { refuse: () => (++calls === 2 ? 'Nope' : null) })
    await page.goto(`/upload.html?upload=${encodeURIComponent(SERVICE)}`)
    await page.locator('#files').setInputFiles([photo('a.png'), photo('b.png')])
    await expect(page.locator('#list li.done')).toHaveCount(1)
    await expect(page.locator('#list li.error')).toHaveCount(1)
    await expect(page.locator('#thanksText')).toContainText("1 didn't upload")
  })

  test('with no upload service set, the page says uploads are not open and offers nothing to click', async ({ page }) => {
    await page.goto('/upload.html')
    await expect(page.locator('#closed')).toBeVisible()
    await expect(page.locator('#form')).toBeHidden()
  })
})

test.describe('the album links to it', () => {
  test.use({ viewport: { width: 1100, height: 700 } })

  test('"Add your photos & videos" is in the menu and at the end of the contact sheet when uploads are set up, and nowhere when they are not', async ({ page }) => {
    await page.goto('/?speed=0&editor=0&handle=0&tabs=0')
    await page.locator('.vadli-tile').first().waitFor()
    await page.locator('.vadli-menu-btn').click()
    await expect(page.locator('.vadli-contribute')).toBeHidden()
    await page.goto(`/?speed=0&editor=0&handle=0&tabs=0&upload=${encodeURIComponent(SERVICE)}`)
    await page.locator('.vadli-tile').first().waitFor()
    await page.locator('.vadli-menu-btn').click()
    const link = page.locator('.vadli-contribute')
    await expect(link).toBeVisible()
    await expect(link).toHaveText('Add your photos & videos')
    expect(await link.getAttribute('href')).toContain('upload.html?upload=')
    // and at the end of the contact sheet
    await page.keyboard.press('Escape')
    await page.locator('.vadli-tb-view').click()
    await page.evaluate(() => { const f = document.querySelector('.vadli-field') as HTMLElement; f.scrollTop = f.scrollHeight })
    await expect(page.locator('.vadli-footer-act', { hasText: 'Add your photos & videos' })).toBeVisible()
    // it goes there
    await page.locator('.vadli-footer-act', { hasText: 'Add your photos & videos' }).click()
    await expect(page).toHaveURL(/upload\.html\?upload=/)
    await expect(page.locator('h1')).toHaveText('Add your photos & videos')
    await expect(page.locator('#form')).toBeVisible() // (the service address came along)
  })
})
