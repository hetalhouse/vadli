import { describe, expect, it, vi } from 'vitest'
import { getFile, listFolder, loadFolders, sizedThumb, toItem } from '../src/drive'

const ROOT = '1RootFolderIdRootFolderId'
const SUB = '1SubFolderIdSubFolderId0'
const KEY = 'k&y'

const img = (id: string, extra = {}) => ({
  id, name: `${id}.jpg`, mimeType: 'image/jpeg', imageMediaMetadata: { width: 800, height: 600 }, ...extra,
})
const vid = (id: string) => ({
  id, name: `${id}.mp4`, mimeType: 'video/mp4', videoMediaMetadata: { width: 1920, height: 1080 },
})
const folder = (id: string) => ({ id, name: 'sub', mimeType: 'application/vnd.google-apps.folder' })

/** Fake Drive: maps the folder id found in `q` to a list of pages. */
function fakeDrive(tree: Record<string, any[][]>) {
  return vi.fn(async (input: any) => {
    const url = new URL(String(input))
    const parent = /'([^']+)' in parents/.exec(url.searchParams.get('q') ?? '')![1]
    const pages = tree[parent]
    if (!pages) return new Response(JSON.stringify({ error: { message: 'File not found' } }), { status: 404 })
    const i = Number(url.searchParams.get('pageToken') ?? 0)
    return new Response(JSON.stringify({ files: pages[i], nextPageToken: i + 1 < pages.length ? String(i + 1) : undefined }))
  })
}

describe('toItem', () => {
  it('maps images and swaps dimensions for sideways EXIF rotation', () => {
    expect(toItem(img('a1', { imageMediaMetadata: { width: 800, height: 600, rotation: 1 } }), KEY)).toMatchObject({
      kind: 'image', width: 600, height: 800,
    })
  })
  it('maps videos with an encoded-key media url and an embed fallback', () => {
    const v = toItem(vid('v1'), KEY)!
    expect(v.kind).toBe('video')
    expect(v.video).toBe('https://www.googleapis.com/drive/v3/files/v1?alt=media&key=k%26y')
    expect(v.embed).toBe('https://drive.google.com/file/d/v1/preview')
  })
  it('carries a video\'s length (Drive sends durationMillis as a string) for the tile badge, and leaves it out when unknown', () => {
    const v = toItem({ ...vid('v2'), videoMediaMetadata: { width: 1280, height: 1280, durationMillis: '3000' } }, KEY)!
    expect(v.duration).toBe(3)
    expect(toItem(vid('v3'), KEY)!.duration).toBeUndefined() // still processing: no metadata yet
    expect(toItem(img('i2'), KEY)!.duration).toBeUndefined() // never on a photo
  })
  it('points images straight at googleusercontent (no CORS-less redirect hop)', () => {
    const i = toItem(img('abc1234567'), KEY)!
    expect(i.thumb).toBe('https://lh3.googleusercontent.com/d/abc1234567=w400')
    expect(i.full).toBe('https://lh3.googleusercontent.com/d/abc1234567=w1600')
  })
  it('ignores other file types and defaults to 4:3 without metadata', () => {
    expect(toItem({ id: 'd', name: 'd', mimeType: 'application/pdf' }, KEY)).toBeNull()
    expect(toItem({ id: 'i', name: 'i', mimeType: 'image/png' }, KEY)).toMatchObject({ width: 4, height: 3 })
  })
})

describe('listFolder', () => {
  it('follows nextPageToken', async () => {
    const f = fakeDrive({ [ROOT]: [[img('a'), img('b')], [vid('c')]] })
    const items = await listFolder(ROOT, { apiKey: KEY, fetch: f as any })
    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('only descends into subfolders when recursive', async () => {
    const tree = { [ROOT]: [[img('a'), folder(SUB)]], [SUB]: [[img('b')]] }
    expect((await listFolder(ROOT, { apiKey: KEY, fetch: fakeDrive(tree) as any })).map((i) => i.id)).toEqual(['a'])
    expect(
      (await listFolder(ROOT, { apiKey: KEY, recursive: true, fetch: fakeDrive(tree) as any })).map((i) => i.id),
    ).toEqual(['a', 'b'])
  })
  it('does not loop on a folder that contains itself', async () => {
    const f = fakeDrive({ [ROOT]: [[folder(ROOT), img('a')]] })
    await listFolder(ROOT, { apiKey: KEY, recursive: true, fetch: f as any })
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('surfaces the Drive error message', async () => {
    await expect(listFolder(ROOT, { apiKey: KEY, fetch: fakeDrive({}) as any })).rejects.toThrow('Drive API 404: File not found')
  })
  it('refuses a folder id that could break out of the query', async () => {
    const f = fakeDrive({})
    expect(await listFolder("x' or '1'='1", { apiKey: KEY, fetch: f as any })).toEqual([])
    expect(f).not.toHaveBeenCalled()
  })
})

describe('loadFolders / getFile', () => {
  it('merges several folders and dedupes by file id', async () => {
    const f = fakeDrive({ [ROOT]: [[img('a'), img('b')]], [SUB]: [[img('b'), img('c')]] })
    const items = await loadFolders([ROOT, SUB], { apiKey: KEY, fetch: f as any })
    expect(items.map((i) => i.id).sort()).toEqual(['a', 'b', 'c'])
  })
  it('getFile returns null for a bad id without calling Drive', async () => {
    const f = vi.fn()
    expect(await getFile('nope', { apiKey: KEY, fetch: f as any })).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
})

describe('sizedThumb', () => {
  const u = 'https://lh3.googleusercontent.com/d/abc1234567=w400'
  it('stays at 400 for normal tiles, even a little over on retina (slack)', () => {
    expect(sizedThumb(u, 240, 1)).toBe(u)
    expect(sizedThumb(u, 240, 2)).toBe(u) // 480*0.8 = 384 <= 400
  })
  it('steps up for bigger tiles / denser screens, capped at 1600', () => {
    expect(sizedThumb(u, 480, 2)).toBe('https://lh3.googleusercontent.com/d/abc1234567=w800')
    expect(sizedThumb(u, 720, 2)).toBe('https://lh3.googleusercontent.com/d/abc1234567=w1200')
    expect(sizedThumb(u, 5000, 3)).toBe('https://lh3.googleusercontent.com/d/abc1234567=w1600')
  })
  it('leaves other URLs alone', () => {
    expect(sizedThumb('data:image/svg+xml,xx', 900, 2)).toBe('data:image/svg+xml,xx')
    expect(sizedThumb('https://example.com/a.jpg', 900, 2)).toBe('https://example.com/a.jpg')
  })
})
