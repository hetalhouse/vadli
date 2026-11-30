/** Drive file/folder IDs are url-safe base64-ish. Validate before they reach a query string. */
const ID = /^[A-Za-z0-9_-]{10,}$/

export function isDriveId(s: unknown): s is string {
  return typeof s === 'string' && ID.test(s)
}

export interface ShareState {
  folders: string[]
  file?: string
  /** A shared subset of the album, as file ids. */
  selection?: string[]
  /** Open in the contact sheet instead of the drifting cloud. */
  view?: 'sheet'
}

/** Longest selection a link may carry; keeps the URL under common length limits. */
export const MAX_SHARED_SELECTION = 100

/** Share link = `?f=<folder>,<folder>#s=<file>,<file>&v=sheet&m=<file>` (`s` = shared selection, `v` = view, `m` = open item). */
export function buildShare(base: string, state: ShareState): string {
  const url = new URL(base)
  url.search = ''
  url.hash = ''
  const folders = state.folders.filter(isDriveId)
  if (folders.length) url.searchParams.set('f', folders.join(','))
  const parts: string[] = []
  const sel = (state.selection ?? []).filter(isDriveId).slice(0, MAX_SHARED_SELECTION)
  if (sel.length) parts.push(`s=${sel.join(',')}`)
  if (state.view === 'sheet') parts.push('v=sheet')
  if (state.file && isDriveId(state.file)) parts.push(`m=${state.file}`)
  url.hash = parts.join('&')
  return url.toString()
}

export function parseShare(loc: { search: string; hash: string }): ShareState {
  const q = new URLSearchParams(loc.search)
  const folders = (q.get('f') ?? '').split(',').map((s) => s.trim()).filter(isDriveId)
  const h = new URLSearchParams(loc.hash.replace(/^#/, ''))
  const m = h.get('m')
  const selection = (h.get('s') ?? '').split(',').filter(isDriveId).slice(0, MAX_SHARED_SELECTION)
  return { folders, file: m && isDriveId(m) ? m : undefined, selection, view: h.get('v') === 'sheet' ? ('sheet' as const) : undefined }
}
