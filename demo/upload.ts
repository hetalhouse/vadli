// The guest upload page: pick photos and videos, they go straight to a private Google Drive folder ("Incoming") that the album does not read; the album's owners
// review them and move the good ones into the album. No account needed for the guest.
//
// How: the page asks a small Google Apps Script (scripts/guest-upload.gs, deployed as a web app on the owner's account) for an upload slot per file, then sends the
// file's bytes straight to Google in chunks (Drive's "resumable upload"), so even a long video never passes through the script. The script's address is
// VITE_UPLOAD_URL (a repo variable at deploy), or `?upload=<url>` (the e2e tests use it).

const params = new URLSearchParams(location.search)
const endpoint = params.get('upload') || (import.meta.env.VITE_UPLOAD_URL as string | undefined) || ''
const REVIEWERS = 'Hetal and Brady'
const CHUNK = 8 * 1024 * 1024 // a multiple of 256 KiB, as Drive requires of every chunk but the last
const MAX_BYTES = 2 * 1024 * 1024 * 1024
const MAX_FILES = 100
const PARALLEL = 2
const OK_EXT = /\.(jpe?g|png|gif|webp|avif|heic|heif|mov|mp4|m4v|3gp|webm)$/i

type Status = 'waiting' | 'uploading' | 'done' | 'error' | 'rejected'
interface Job {
  file: File
  status: Status
  sent: number
  error?: string
  li: HTMLLIElement
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const list = $<HTMLUListElement>('list')
const input = $<HTMLInputElement>('files')
const fromEl = $<HTMLInputElement>('from')
const thanks = $('thanks')
const jobs: Job[] = []
let running = 0

const back = params.get('back')
if (back) {
  $<HTMLAnchorElement>('back').href = back
  $<HTMLAnchorElement>('thanksBack').href = back
}
try {
  fromEl.value = localStorage.getItem('vadli:upload-from') ?? ''
} catch {
  /* storage blocked: the name is just not remembered */
}
fromEl.addEventListener('change', () => {
  try {
    localStorage.setItem('vadli:upload-from', fromEl.value.trim())
  } catch {
    /* ignore */
  }
})
if (!endpoint) {
  $('form').hidden = true
  $('closed').hidden = false
}

const kind = (f: File) => (f.type || (/\.(mov|mp4|m4v|3gp|webm)$/i.test(f.name) ? 'video/*' : 'image/*'))
const accepted = (f: File) => /^(image|video)\//.test(f.type) || OK_EXT.test(f.name)
const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

function render(j: Job) {
  const pct = j.file.size ? Math.min(100, Math.round((j.sent / j.file.size) * 100)) : 0
  j.li.className = j.status
  const status = $$(j.li, '.status')
  status.textContent =
    j.status === 'waiting' ? 'Waiting' : j.status === 'uploading' ? `${pct}%` : j.status === 'done' ? 'Done ✓' : j.status === 'rejected' ? (j.error ?? 'Not a photo or video') : (j.error ?? 'Failed')
  ;($$(j.li, '.bar i') as HTMLElement).style.width = `${j.status === 'done' ? 100 : pct}%`
  $$(j.li, '.bar').hidden = j.status === 'rejected' || j.status === 'error'
  const retry = $$(j.li, 'button') as HTMLButtonElement
  retry.hidden = j.status !== 'error'
}
function $$(root: Element, sel: string) {
  return root.querySelector(sel) as HTMLElement
}

function add(files: File[]) {
  thanks.hidden = true
  for (const file of files.slice(0, MAX_FILES - jobs.length)) {
    const li = document.createElement('li')
    li.innerHTML = '<div class="row"><span class="name"></span><span class="status"></span></div><div class="bar"><i></i></div><button type="button" hidden>Try again</button>'
    ;($$(li, '.name') as HTMLElement).textContent = `${file.name} · ${size(file.size)}`
    const j: Job = { file, status: 'waiting', sent: 0, li }
    if (!accepted(file)) Object.assign(j, { status: 'rejected', error: 'Only photos and videos, please' })
    else if (!file.size) Object.assign(j, { status: 'rejected', error: 'This file is empty' })
    else if (file.size > MAX_BYTES) Object.assign(j, { status: 'rejected', error: 'Too big (over 2 GB)' })
    ;($$(li, 'button') as HTMLButtonElement).addEventListener('click', () => {
      j.status = 'waiting'
      j.sent = 0
      j.error = undefined
      render(j)
      thanks.hidden = true
      pump()
    })
    jobs.push(j)
    list.append(li)
    render(j)
  }
  pump()
}

function pump() {
  while (running < PARALLEL) {
    const next = jobs.find((j) => j.status === 'waiting')
    if (!next) break
    running++
    next.status = 'uploading'
    render(next)
    upload(next)
      .then(() => (next.status = 'done'))
      .catch((e: Error) => Object.assign(next, { status: 'error', error: e.message || 'Failed' }))
      .finally(() => {
        running--
        render(next)
        pump()
        finished()
      })
  }
}

/** Every file is either done, or failed, or turned away: say thank you (once) if at least one arrived. */
function finished() {
  if (running || jobs.some((j) => j.status === 'waiting' || j.status === 'uploading')) return
  const done = jobs.filter((j) => j.status === 'done').length
  const failed = jobs.filter((j) => j.status === 'error').length
  if (!done) return
  $('thanksText').textContent =
    `Your ${done === 1 ? 'photo or video' : 'photos and videos'} will be added to the collection once ${done === 1 ? 'it has' : 'they have'} been reviewed by ${REVIEWERS}.` +
    (failed ? ` ${failed} didn't upload: use "Try again" above.` : '')
  thanks.hidden = false
  thanks.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

async function upload(j: Job) {
  const f = j.file
  // 1. a slot for this file (the script makes it, in the private folder)
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // (text/plain: no pre-flight request, which Apps Script cannot answer)
    body: JSON.stringify({ action: 'start', name: f.name, size: f.size, type: kind(f), from: fromEl.value.trim() }),
  }).catch(() => {
    throw new Error("Couldn't reach the upload service")
  })
  let slot: { ok?: boolean; url?: string; error?: string }
  try {
    slot = await res.json()
  } catch {
    throw new Error("The upload service didn't answer")
  }
  if (!slot.ok || !slot.url) throw new Error(slot.error || "The upload service said no")
  // 2. the bytes, straight to Google, in chunks
  let start = 0
  while (start < f.size) {
    const end = Math.min(start + CHUNK, f.size)
    const out = await putChunk(slot.url, f.slice(start, end), `bytes ${start}-${end - 1}/${f.size}`, (n) => {
      j.sent = start + n
      render(j)
    })
    if (out.status === 308) {
      const got = /bytes=0-(\d+)/.exec(out.range ?? '')
      start = got ? Number(got[1]) + 1 : end // (the answer may not let us read which byte it has: a 308 to a whole chunk means that chunk is in)
    } else if (out.status === 200 || out.status === 201) {
      j.sent = f.size
      return
    } else throw new Error(`Google answered ${out.status}`)
  }
}

/** One chunk, with a few tries (a phone's connection comes and goes). */
async function putChunk(url: string, body: Blob, range: string, progress: (n: number) => void) {
  let last = 'network'
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 600 * 2 ** attempt))
    try {
      const out = await new Promise<{ status: number; range: string | null }>((resolve, reject) => {
        const x = new XMLHttpRequest()
        x.open('PUT', url)
        x.setRequestHeader('Content-Range', range)
        x.upload.onprogress = (e) => progress(e.loaded)
        x.onload = () => resolve({ status: x.status, range: x.getResponseHeader('Range') })
        x.onerror = () => reject(new Error('network'))
        x.send(body)
      })
      if (out.status < 500) return out // 308 (keep going), 200 / 201 (done) or a definite no (4xx: no point repeating)
      last = `Google answered ${out.status}`
    } catch (e) {
      last = (e as Error).message
    }
  }
  throw new Error(last === 'network' ? 'The connection dropped' : last)
}

input.addEventListener('change', () => {
  add([...(input.files ?? [])])
  input.value = '' // (so choosing the same photo again works)
})
$('more').addEventListener('click', () => {
  thanks.hidden = true
  input.click()
})
addEventListener('beforeunload', (e) => {
  if (running) e.preventDefault() // "leave the page?" while something is still going up
})
