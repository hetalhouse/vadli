#!/usr/bin/env node
// Turn a public Apple Music playlist into a track list the site can play with a plain <audio> element: title,
// artist, artwork and Apple's 30-second preview file for each song, in playlist order.
//
//   npm run build
//   node scripts/build-soundtrack.mjs --playlist https://music.apple.com/us/playlist/<name>/pl.u-... --out demo-dist/soundtrack.json
//
// It reads the playlist page (its song ids are in the page's server data), then asks Apple's public iTunes Lookup
// service for each song's preview. Run it at deploy time (the workflow does, daily) so the list stays fresh.
// Options also read env vars: --playlist VITE_SOUNDTRACK, --out SOUNDTRACK_OUT.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { appleMusicEmbed, extractPlaylistSongIds, tracksFromLookup } from '../packages/vadli/dist/vadli.js'

const arg = (name, env) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : process.env[env]
}
const playlist = arg('playlist', 'VITE_SOUNDTRACK')
const out = arg('out', 'SOUNDTRACK_OUT') ?? 'demo-dist/soundtrack.json'

const embed = playlist ? appleMusicEmbed(playlist) : null
if (!embed || embed.kind !== 'playlist') {
  console.error('Need --playlist <public Apple Music playlist link> (https://music.apple.com/<storefront>/playlist/<name>/pl.…)')
  process.exit(2)
}
const storefront = new URL(embed.url).pathname.split('/')[1]
const pageUrl = embed.url.replace('https://embed.music.apple.com', 'https://music.apple.com')

const res = await fetch(pageUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; vadli-soundtrack-build)' } })
if (!res.ok) throw new Error(`Apple Music page answered ${res.status} (is the playlist public?)`)
const ids = extractPlaylistSongIds(await res.text())
if (!ids.length) throw new Error('No songs found on that playlist page (private, empty, or Apple changed the page)')

const results = []
for (let i = 0; i < ids.length; i += 150) {
  const r = await fetch(`https://itunes.apple.com/lookup?country=${storefront}&entity=song&id=${ids.slice(i, i + 150).join(',')}`)
  if (!r.ok) throw new Error(`iTunes lookup answered ${r.status}`)
  results.push(...(await r.json()).results)
}
const tracks = tracksFromLookup(results, ids)
if (!tracks.length) throw new Error('None of the songs has a preview available')

await mkdir(dirname(out), { recursive: true })
await writeFile(out, JSON.stringify(tracks))
console.log(`Wrote ${tracks.length} of ${ids.length} tracks to ${out}${tracks.length < ids.length ? ` (${ids.length - tracks.length} have no preview)` : ''}`)
