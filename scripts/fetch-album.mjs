#!/usr/bin/env node
// Read a Google Photos shared album (unofficial; see src/album.ts) and write it as JSON the demo/library can load:
// { title, items: VadliItem[] }. Run it at build time, not in the browser (cross-origin rules block it there).
//
//   npm run build
//   node scripts/fetch-album.mjs --album https://photos.app.goo.gl/XXXX --out demo/public/album.json
//
// Options also read env vars: --album ALBUM_URL, --out ALBUM_OUT. Either link form works (the short
// photos.app.goo.gl link or the long photos.google.com/share/... link); the album must be shared "anyone with the link".
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fetchAlbum } from '../dist/vadli.js'

const arg = (name, env) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : process.env[env]
}

const link = arg('album', 'ALBUM_URL')
const out = arg('out', 'ALBUM_OUT') ?? 'demo/public/album.json'
if (!link) {
  console.error('Need --album <link> (or ALBUM_URL). See the header of this file.')
  process.exit(2)
}

try {
  const album = await fetchAlbum(link)
  if (!album.items.length) throw new Error('The album has no photos')
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(album))
  console.log(`Wrote ${album.items.length} photos${album.title ? ` from "${album.title}"` : ''} to ${out}`)
} catch (e) {
  console.error(`fetch-album: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
