// The 3D contact sheet prototype (src/view3d.ts). Photos come from album.json next to the page (a Google Photos album: see
// scripts/fetch-album.mjs, add --thumbs so the images can be WebGL textures), else from Drive (VITE_DRIVE_API_KEY / VITE_DRIVE_FOLDERS).
// `?curv=<-45..45>` bends the panels; `?magnify=0` turns the lens off.
import { loadFolders, type VadliItem } from '../packages/vadli/src'
import { createView3D } from '../packages/vadli/src/view3d'

const q = new URLSearchParams(location.search)
const msg = document.getElementById('msg')!

async function loadItems(): Promise<{ title?: string; items: VadliItem[] }> {
  const album = await fetch(new URL('album.json', document.baseURI))
    .then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? (r.json() as Promise<{ title?: string; items?: VadliItem[] }>) : null))
    .catch(() => null)
  if (album?.items?.length) return { title: album.title, items: album.items }
  const key = import.meta.env.VITE_DRIVE_API_KEY as string | undefined
  const folders = ((import.meta.env.VITE_DRIVE_FOLDERS as string | undefined) ?? '').split(',').filter(Boolean)
  if (key && folders.length) return { items: await loadFolders(folders, { apiKey: key, recursive: true }) }
  return { items: [] }
}

const { title, items } = await loadItems()
const photos = items.filter((i) => i.kind === 'image')
if (!photos.length) {
  msg.textContent = 'No photos: put an album.json next to this page (scripts/fetch-album.mjs) or set VITE_DRIVE_API_KEY and VITE_DRIVE_FOLDERS.'
} else {
  msg.remove()
  const view = createView3D(document.getElementById('stage')!, {
    items: photos,
    title,
    ...(q.has('curv') ? { curvature: Number(q.get('curv')) } : {}),
    ...(q.get('magnify') === '0' ? { magnify: false } : {}),
  })
  ;(window as unknown as { view3d: unknown }).view3d = view
}
