#!/usr/bin/env node
// Read a Google Photos shared album (unofficial; see src/album.ts) and write it as JSON the demo/library can load:
// { title, items: VadliItem[] }. Run it at build time, not in the browser (cross-origin rules block it there).
//
//   npm run build
//   node scripts/fetch-album.mjs --album https://photos.app.goo.gl/XXXX --out demo/public/album.json
//
// Add --thumbs demo/public/thumbs to ALSO download a same-origin copy of every thumbnail (~40 KB each) and set `texture` on
// each item: the 3D view paints images as WebGL textures, which Google Photos' image servers don't allow cross-origin.
//
// Options also read env vars: --album ALBUM_URL, --out ALBUM_OUT, --thumbs ALBUM_THUMBS. Either link form works (the short
// photos.app.goo.gl link or the long photos.google.com/share/... link); the album must be shared "anyone with the link".
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fetchAlbum } from '../packages/vadli/dist/vadli.js'

const arg = (name, env) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : process.env[env]
}

const link = arg('album', 'ALBUM_URL')
const out = arg('out', 'ALBUM_OUT') ?? 'demo/public/album.json'
const thumbs = arg('thumbs', 'ALBUM_THUMBS')
if (!link) {
  console.error('Need --album <link> (or ALBUM_URL). See the header of this file.')
  process.exit(2)
}

/** Download each item's thumbnail to `dir/<id>.jpg` (6 at a time, retrying) and point `item.texture` at it, relative to the page. */
async function downloadThumbs(items, dir) {
  await mkdir(dir, { recursive: true })
  const fetchOnce = async (url) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url)
        if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) return Buffer.from(await res.arrayBuffer())
        throw new Error(`HTTP ${res.status}`)
      } catch (e) {
        if (attempt >= 3) throw e
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
      }
    }
  }
  let next = 0
  let bytes = 0
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++]
      const data = await fetchOnce(item.thumb)
      await writeFile(join(dir, `${item.id}.jpg`), data)
      item.texture = `${basename(dir)}/${item.id}.jpg`
      bytes += data.length
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  console.log(`Downloaded ${items.length} thumbnails (${(bytes / 1e6).toFixed(1)} MB) to ${dir}`)
}

try {
  const album = await fetchAlbum(link)
  if (!album.items.length) throw new Error('The album has no photos')
  if (thumbs) await downloadThumbs(album.items, thumbs)
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(album))
  console.log(`Wrote ${album.items.length} photos${album.title ? ` from "${album.title}"` : ''} to ${out}`)
} catch (e) {
  console.error(`fetch-album: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
