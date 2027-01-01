import type { Vadli, VadliFooter, VadliHeader, VadliItem, VadliOptions } from './types'
import { MAX_SHARED_SELECTION, buildShare, isDriveId, parseShare } from './share'
import { getFile, loadFolders, sizedThumb, thumbUrl } from './drive'
import { fetchFeed } from './feed'
import { clock } from './clock'
import { resolveBrand } from './brand'
import { makeZip } from './zip'
import { createQueue, type LoadResult } from './queue'
import { appleMusicEmbed } from './soundtrack'
import { createPlayer, type PlayerState, type SoundtrackTrack } from './player'
import { createSheetEditor, type SheetEditor } from './sheet'

interface Tile {
  el: HTMLElement
  img: HTMLImageElement
  /** The pick circle (when photos can be picked). */
  chk?: HTMLButtonElement
  item: VadliItem
  /** Long-edge size class; kept when the tile is recycled to a new item. */
  size: number
  depth: number
  /** Stacking order while drifting (depth-based, or lifted by a click). */
  z: number
  raised?: boolean
  x: number
  y: number
  w: number
  h: number
  vx: number
  vy: number
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Standard line icons (24px grid, drawn in currentColor) for the expanded photo's bar. */
const ICONS = {
  select: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
  share: '<path d="M12 15V3"/><path d="M8.5 6.5L12 3l3.5 3.5"/><path d="M7 10H5.5A1.5 1.5 0 0 0 4 11.5v8A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H17"/>',
  download: '<path d="M12 3v12"/><path d="M7.5 11L12 15.5 16.5 11"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  cloud: '<path d="M7.5 18.5a4.25 4.25 0 0 1-.7-8.45A5.75 5.75 0 0 1 17.8 9a4.75 4.75 0 0 1-.3 9.5z"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  picks: '<path d="M12 20.5s-7.5-4.4-7.5-10.2A4.3 4.3 0 0 1 12 7.7a4.3 4.3 0 0 1 7.5 2.6c0 5.8-7.5 10.2-7.5 10.2z"/>',
  music: '<path d="M9 18V6.5l10-2V16"/><circle cx="6.75" cy="18" r="2.25"/><circle cx="16.75" cy="16" r="2.25"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
} as const

/** A square icon button. The words live in aria-label / title, so it is still announced and hoverable. */
function iconBtn<K extends 'button' | 'a'>(tag: K, name: keyof typeof ICONS, label: string): HTMLElementTagNameMap[K] {
  const b = el(tag, `vadli-btn vadli-icon-btn vadli-icon-${name}`)
  b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`
  b.setAttribute('aria-label', label)
  b.title = label
  return b
}

/** `short` is the one-word caption the bottom bar shows under the icon (hidden everywhere else). */
function setIcon(b: HTMLElement, name: keyof typeof ICONS, label: string, short?: string) {
  b.querySelector('svg')!.innerHTML = ICONS[name]
  b.setAttribute('aria-label', label)
  b.title = label
  if (short !== undefined) {
    const c = b.querySelector('.vadli-tb-label')
    if (c) c.textContent = short
  }
}

function tabLabel(b: HTMLElement, text: string) {
  b.append(el('span', 'vadli-tb-label', text))
}

/**
 * Several Vadlis can share a page (a photo album and a video album). The keyboard (Esc, arrows, Page Down...) belongs to the one the
 * visitor last used; one that is not showing (a hidden tab) never reacts. With a single instance nothing changes.
 */
interface Seat {
  visible(): boolean
}
const seats = new Set<Seat>()
let activeSeat: Seat | null = null

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const e = document.createElement(tag)
  e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

export function createVadli(root: HTMLElement, options: VadliOptions = {}): Vadli {
  const opts = { maxTiles: 48, speed: 1, minSize: 90, maxSize: 240, syncUrl: true, showCount: true, selectable: true, scale: 'auto' as 'auto' | number, maxScale: 3, view: 'cloud' as 'cloud' | 'sheet', ...options }
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const speed = reduced ? 0 : opts.speed

  root.classList.add('vadli')
  // Touch screens get the explore helpers (a bottom handle, a first-visit hint, pull-down to return); see `handle` in types.ts.
  const touchUi = opts.handle !== false && typeof matchMedia === 'function' && matchMedia('(hover: none)').matches
  root.classList.toggle('vadli--touch', touchUi)
  // The explore helpers (the handle, the first-visit hint, and scrolling / keys that lead on from the cloud) are for every screen, not just touch ones
  const explore = opts.handle !== false
  root.classList.toggle('vadli--explore', explore)
  // ...and the quick actions become a labelled bar along the bottom (see `tabs` in types.ts)
  const tabs = opts.tabs !== false && typeof matchMedia === 'function' && matchMedia('(hover: none)').matches
  // On a touch screen a tap on an expanded photo hides everything but the photo (and, where the browser allows it, takes the screen: see `immersive` in types.ts)
  const immersiveOk = opts.immersive !== false && typeof matchMedia === 'function' && matchMedia('(hover: none)').matches
  root.classList.toggle('vadli--tabs', tabs)
  const bg = el('div', 'vadli-bg')
  const sheetHost = el('div', 'vadli-sheet') // the fabric canvas lives here (contact sheet / picks view)
  const field = el('div', 'vadli-field')
  const spacer = el('div', 'vadli-spacer') // gives the grid its scroll height
  field.append(spacer)
  const status = el('div', 'vadli-status', 'Loading…')
  const bar = el('div', 'vadli-bar')
  const title = el('span', 'vadli-title')
  const note = el('span', 'vadli-note')
  const pickBtn = iconBtn('button', 'select', 'Select')
  const shareBtn = iconBtn('button', 'share', 'Share')
  // The header's share icon, far right: sends the picked photos and videos themselves (or the open one), or the album's link when nothing is picked
  const shareTop = iconBtn('button', 'share', 'Share')
  shareTop.classList.add('vadli-sharetop')
  const shareBadge = el('span', 'vadli-sharetop-badge')
  shareBadge.hidden = true
  shareTop.append(shareBadge)
  const shareNote = el('div', 'vadli-sharenote') // a line under it: "Preparing 3…", "Sent the first 10 of 14"
  shareNote.hidden = true
  shareNote.setAttribute('role', 'status')
  const dlLink = iconBtn('a', 'download', 'Download')
  const closeBtn = iconBtn('button', 'close', 'Close')
  dlLink.target = '_blank'
  dlLink.rel = 'noopener'
  pickBtn.type = shareBtn.type = closeBtn.type = 'button'
  pickBtn.hidden = !opts.selectable
  bar.append(title, note, pickBtn, shareBtn, dlLink, closeBtn)

  // Picks actions (view / share / download / clear): a section of the menu.
  const selBar = el('div', 'vadli-sel')
  const selLabel = el('span', 'vadli-sel-label')
  const selNote = el('span', 'vadli-note')
  const viewBtn = el('button', 'vadli-btn')
  const saveBtn = el('button', 'vadli-btn', 'Save to my picks')
  const shareSelBtn = el('button', 'vadli-btn', 'Share picks as a link')
  const zipBtn = el('button', 'vadli-btn', 'Download .zip')
  const clearBtn = el('button', 'vadli-btn', 'Clear')
  for (const b of [viewBtn, saveBtn, shareSelBtn, zipBtn, clearBtn]) b.type = 'button'
  selBar.append(selLabel, selNote, viewBtn, saveBtn, shareSelBtn, zipBtn, clearBtn)

  // View switch: the drifting cloud or the contact sheet.
  const cloudBtn = el('button', 'vadli-btn', 'Cloud')
  const sheetBtn = el('button', 'vadli-btn', 'Contact sheet')
  cloudBtn.type = sheetBtn.type = 'button'

  // Select mode: taps on photos toggle them instead of expanding (the obvious way to pick on a phone).
  const shareViewBtn = el('button', 'vadli-btn', 'Share this view')
  shareViewBtn.type = 'button'
  // "Add yours": a link to the page where guests upload (see `contribute` in types.ts)
  const contribute = (() => {
    if (!opts.contribute?.href) return null
    try {
      const u = new URL(opts.contribute.href, location.href)
      if (!['http:', 'https:', 'mailto:'].includes(u.protocol)) return null
      return { label: opts.contribute.label || 'Add your photos', href: u.href }
    } catch {
      return null
    }
  })()
  const contributeLink = el('a', 'vadli-btn vadli-contribute', contribute?.label ?? '') as HTMLAnchorElement
  contributeLink.hidden = !contribute
  if (contribute) contributeLink.href = contribute.href

  // Music: one tap plays, nothing else appears on screen.
  const musicRow = el('div', 'vadli-menu-music')
  const musicBtn = el('button', 'vadli-btn', `♪ Play ${opts.soundtrackLabel ?? 'music'}`)
  const musicNext = el('button', 'vadli-btn', 'Next track ›')
  const musicNow = el('div', 'vadli-music-now')
  const musicLink = el('a', 'vadli-btn', 'Open the full playlist in Apple Music ↗')
  musicBtn.type = musicNext.type = 'button'
  musicLink.target = '_blank'
  musicLink.rel = 'noopener'
  musicRow.hidden = true
  musicNext.hidden = true
  musicLink.hidden = true
  musicRow.append(musicBtn, musicNow, musicNext, musicLink)

  // Sheet editor controls: a docked bar (only while the sheet / picks editor is showing) and a Reset row in the menu.
  const editBar = el('div', 'vadli-editbar')
  editBar.hidden = true
  const editHint = el('div', 'vadli-edit-hint')
  const ebOpen = el('button', 'vadli-btn', 'Open')
  const ebPick = el('button', 'vadli-btn', '✓ Pick')
  const ebBigger = el('button', 'vadli-btn', '＋ Bigger')
  const ebSmaller = el('button', 'vadli-btn', '－ Smaller')
  const ebRestore = el('button', 'vadli-btn', '↺ Restore')
  ebRestore.title = 'Put this photo back at its original size and place'
  const ebDelete = el('button', 'vadli-btn', 'Delete')
  const ebDone = el('button', 'vadli-btn', 'Done')
  const ebReset = el('button', 'vadli-btn vadli-reset', 'Reset')
  const menuReset = el('button', 'vadli-btn vadli-reset', 'Reset sheet layout')
  for (const b of [ebOpen, ebPick, ebBigger, ebSmaller, ebRestore, ebDelete, ebDone, ebReset, menuReset]) b.type = 'button'
  menuReset.hidden = true
  editBar.append(editHint, ebOpen, ebPick, ebBigger, ebSmaller, ebRestore, ebDelete, ebDone, ebReset)

  // The one menu, top-right. Docked (no pop-up); a transparent scrim catches an outside tap to close it.
  const menuBtn = el('button', 'vadli-btn vadli-menu-btn', '☰')
  const menuBadge = el('span', 'vadli-menu-badge')
  menuBadge.hidden = true
  menuBtn.append(menuBadge)
  menuBtn.type = 'button'
  menuBtn.setAttribute('aria-label', 'Menu')
  menuBtn.setAttribute('aria-haspopup', 'true')
  menuBtn.setAttribute('aria-expanded', 'false')
  // Quick icons beside the menu button (which ones show depends on the screen width; the menu keeps the rest).
  const tbView = iconBtn('button', 'grid', 'Contact sheet')
  const tbPicks = iconBtn('button', 'picks', 'View picks')
  const tbMusic = iconBtn('button', 'music', 'Play music')
  tbView.classList.add('vadli-tb', 'vadli-tb-view')
  tbPicks.classList.add('vadli-tb', 'vadli-tb-picks')
  tbMusic.classList.add('vadli-tb', 'vadli-tb-music')
  tbPicks.hidden = tbMusic.hidden = true
  tabLabel(tbView, 'Sheet')
  tabLabel(tbPicks, 'Picks')
  tabLabel(tbMusic, 'Play')
  tabLabel(menuBtn, 'More')
  const tbBadge = el('span', 'vadli-tb-badge')
  tbBadge.hidden = true
  tbPicks.append(tbBadge)
  const toolbar = el('div', 'vadli-toolbar')
  toolbar.append(tbView, tbPicks, tbMusic, menuBtn)
  const menu = el('div', 'vadli-menu')
  menu.setAttribute('role', 'group')
  menu.setAttribute('aria-label', 'Vadli menu')
  const scrim = el('div', 'vadli-scrim')
  const label = (t: string) => el('div', 'vadli-menu-label', t)
  const viewLabel = label('View')
  const aboutEl = el('div', 'vadli-menu-about') // the footer's text and links, for every view
  aboutEl.hidden = true
  // What is already a header icon at this width is hidden in the menu (see the media queries in style.css).
  viewLabel.classList.add('vadli-dup-view')
  cloudBtn.classList.add('vadli-dup-view')
  sheetBtn.classList.add('vadli-dup-view')
  musicBtn.classList.add('vadli-dup-music')
  viewBtn.classList.add('vadli-dup-picks')
  menu.append(viewLabel, cloudBtn, sheetBtn, shareViewBtn, contributeLink, menuReset, musicRow, selBar, aboutEl)

  // Shown while thumbnails are being retried (Google throttling): say so instead of leaving blanks unexplained.
  const hint = el('div', 'vadli-hint', 'Google is limiting image requests, retrying…')
  hint.hidden = true
  hint.setAttribute('role', 'status')
  // Top-left: how many photos there are in total (the cloud only draws some of them at a time).
  const countEl = el('div', 'vadli-count')
  countEl.hidden = true
  countEl.setAttribute('role', 'status')
  // The page title (an album heading); the count sits under it as its quiet subtitle.
  const titleEl = el('h1', 'vadli-heading')
  titleEl.hidden = true
  const subtitleEl = el('p', 'vadli-subheading') // a date and place, say
  subtitleEl.hidden = true
  // Previous / next, beside an expanded photo: the same big, white, see-through chevrons with a shadow as the arrows between the cloud and the sheet
  const navBtn = (side: 'prev' | 'next', label: string) => {
    const b = el('button', `vadli-nav vadli-nav-${side}`)
    b.type = 'button'
    b.setAttribute('aria-label', label)
    b.title = label
    b.innerHTML = `<svg viewBox="0 0 24 48" aria-hidden="true" focusable="false"><path d="${side === 'prev' ? 'M18 5 L6 24 L18 43' : 'M6 5 L18 24 L6 43'}"/></svg>`
    return b
  }
  const prevBtn = navBtn('prev', 'Previous photo')
  const nextBtn = navBtn('next', 'Next photo')
  const backBtn = iconBtn('button', 'back', 'Back to all photos') // in a picks / shared view
  backBtn.classList.add('vadli-back')
  backBtn.hidden = true
  const headRow = el('div', 'vadli-headrow')
  headRow.append(backBtn, titleEl)
  const head = el('div', 'vadli-head')
  head.append(headRow, subtitleEl, countEl)
  // The closing note: at the end of the contact sheet (inside the scrolling field) and, so every view can reach it, in the menu.
  const footerEl = el('div', 'vadli-footer') // the end of the contact sheet: the menu's links, then the note, then the brand
  const footerActions = el('div', 'vadli-footer-actions')
  const footerBody = el('div', 'vadli-footer-body')
  footerEl.append(footerActions, footerBody)
  // The brand line: the last thing on the sheet, and the last thing in the menu (so every view reaches it)
  const brand = resolveBrand(opts.brand)
  const brandLine = () => {
    const a = el('a', 'vadli-brand') as HTMLAnchorElement
    a.href = brand!.href
    a.target = '_blank'
    a.rel = 'noopener'
    a.innerHTML =
      '<span class="vadli-brand-name"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2" opacity=".7"/><rect x="3" y="13" width="8" height="8" rx="2" opacity=".7"/><rect x="13" y="13" width="8" height="8" rx="2" opacity=".45"/></svg><span class="vadli-brand-label"></span></span><span class="vadli-brand-host"></span>'
    a.querySelector('.vadli-brand-label')!.textContent = brand!.label
    a.querySelector('.vadli-brand-host')!.textContent = `${brand!.host} ↗`
    a.setAttribute('aria-label', `${brand!.label}: ${brand!.host}`)
    return a
  }
  if (brand) {
    footerEl.append(brandLine())
    menu.append(brandLine())
  }
  field.append(footerEl)
  let footerH = 0
  let headerState: VadliHeader = {}
  /** Height taken by the title block at the top, so the sheet / grid start below it (0 without a title). */
  let headH = 0

  // Top-left stack: total count and the retry note, one under the other so they never overlap. (The "N picked · Done" pill is at the bottom, where the handle is.)
  const corner = el('div', 'vadli-corner')
  corner.append(head, hint)
  // The two arrows, one at each end of the way between the cloud and the contact sheet (a big white chevron with a shadow, so it reads as floating
  // above everything): at the bottom of the cloud, tap it or drag it to open the sheet (with a finger you swipe UP, with a mouse you scroll DOWN, so
  // the chevron points the way your hand goes); at the top of the sheet, tap it or drag it to come back. See `handle` in types.ts.
  const arrow = () => {
    const s = el('span', 'vadli-arrow')
    s.setAttribute('aria-hidden', 'true')
    s.innerHTML = '<svg viewBox="0 0 48 24" focusable="false"><path d="M5 18 L24 6 L43 18"/></svg>' // points up; the CSS turns it round where it should point down
    return s
  }
  const handle = el('button', 'vadli-handle') // "449 photos" under the arrow
  handle.type = 'button'
  handle.setAttribute('aria-label', 'Show all photos')
  const handleLabel = el('span', 'vadli-handle-label')
  handle.append(arrow(), handleLabel)
  const upArrow = el('button', 'vadli-uparrow')
  upArrow.type = 'button'
  upArrow.setAttribute('aria-label', 'Back to the cloud')
  upArrow.append(arrow())
  const coach = el('div', 'vadli-coach') // a one-time hint, over the handle
  coach.hidden = true
  coach.setAttribute('role', 'status')
  const pullHint = el('div', 'vadli-pullhint', 'Release for the cloud') // while pulling down at the top of the sheet
  pullHint.hidden = true
  root.append(bg, sheetHost, field, corner, editBar, scrim, menu, toolbar, shareNote, bar, status, prevBtn, nextBtn)
  // The share icon: in the header's row just before ☰ (which is then the last button, far right) on a mouse-and-keyboard screen; on a phone the toolbar is the
  // bottom bar, so the share icon has the top-right corner to itself.
  if (tabs) root.append(shareTop)
  else toolbar.insertBefore(shareTop, menuBtn)
  if (explore) root.append(handle, upArrow, coach, pullHint)

  // A bare Drive id is a file in Drive; anything else is used as an image URL.
  const bgId = opts.background && isDriveId(opts.background) ? opts.background : undefined
  if (opts.background) {
    const src = bgId ? thumbUrl(bgId, 2000) : opts.background
    bg.style.backgroundImage = `url("${src.replace(/["\\\n]/g, '')}")`
    bg.style.setProperty('--vadli-bg-dim', String(Math.min(1, Math.max(0, opts.backgroundDim ?? 0.55))))
    bg.classList.add('has-image')
  }

  let items: VadliItem[] = []
  const byId = new Map<string, VadliItem>()
  let view: VadliItem[] = []
  let booted = false
  let group: string | null = opts.group ?? null // see `groups` in types.ts
  /** The items of the group being shown (all of them when none is chosen). */
  const scope = (): VadliItem[] => (group ? items.filter((i) => i.group === group) : items)
  let queue: VadliItem[] = []
  // 'picks' shows the visitor's selection; 'shared' shows a subset from a link (kept apart from their picks).
  let mode: 'all' | 'picks' | 'shared' = 'all'
  let sharedIds: string[] = []
  const selected = new Set<string>()
  // what the saved picks and the saved sheet layouts belong to: the folders, else the feed's address, else the bare items
  // What the visitor's saved picks and sheet layouts are filed under: the folders, the feed, or (for `items`) the list itself. Two Vadlis on
  // a page each need their own: with a shared key one overwrote the other's picks.
  const itemsKey = opts.items?.length ? `items:${opts.items.length}:${opts.items[0].id}:${opts.items[opts.items.length - 1].id}` : 'items'
  const sourceKey = opts.storageKey || [...(opts.folders ?? []), ...Object.values(opts.groups ?? {}).flat()].sort().join(',') || opts.feed || itemsKey
  const storeKey = `vadli:sel:${sourceKey}`
  let busy = false
  let menuOpen = false
  let editor: SheetEditor | null = null
  let editorGen = 0 // a newer mount supersedes one still loading fabric
  let editorFailed = false // fabric couldn't be loaded: stay on the plain grid
  let armedReset = 0
  let player: ReturnType<typeof createPlayer> | null = null
  // Picks and shared selections show as a still, scrollable grid; the drifting cloud is for browsing everything.
  let grid = false
  let cell = 0
  let k = 1 // current size multiplier
  let raiseSeq = 0 // each click-to-front goes one step above the last
  let layout: 'cloud' | 'sheet' = opts.view
  // Big grids load thumbnails only as they scroll into view, a few at a time (Google 429s bursts).
  const loadQ = createQueue({
    concurrency: opts.imageConcurrency,
    retries: opts.imageRetries,
    baseDelay: opts.imageRetryDelay,
    onChange: (st) => (hint.hidden = st.backingOff === 0),
  })
  const tileOf = new WeakMap<HTMLImageElement, Tile>()
  // Cancels the load currently running on an <img> (when its tile is given a different photo mid-load).
  const cancelOf = new WeakMap<HTMLImageElement, () => void>()
  let io: IntersectionObserver | undefined
  let selTimer = 0
  const tiles: Tile[] = []
  let W = root.clientWidth
  let H = root.clientHeight
  let raf = 0
  let last = 0
  let open: Tile | null = null
  let destroyed = false
  const VIDEO_STALL_MS = 15000 // see mountVideo
  const HOLD_MS = 450 // how long a finger stays on a photo to pick it
  let heldAt = -1e9
  const SHARE_MAX_ITEMS = 10 // one send: a handful of files, not dozens (see shareFiles)
  const SHARE_MAX_BYTES = 25 * 1024 * 1024 // a bigger file (the ceremony film) goes as a link
  type Prepared = { file: File } | { link: true }
  const shareCache = new Map<string, Promise<Prepared>>()
  const shareReady = new Set<string>()
  let shareNoteTimer = 0
  const QUIET_MS = 15000 // see wakeArrows
  let quietTimer = 0
  let wokeAt = 0
  let applying = false
  let noteTimer = 0

  const fail = (e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e))
    status.textContent = err.message
    status.hidden = false
    opts.onError?.(err)
  }

  /** Next photo to show, skipping any another tile is already showing (unless there aren't enough to avoid it). */
  const nextItem = (): VadliItem => {
    const showing = new Set(tiles.map((t) => t.item.id))
    const spare = view.length > showing.size
    for (let tries = 0; tries <= view.length; tries++) {
      if (!queue.length) queue = shuffle([...view])
      const c = queue.pop()!
      if (!spare || !showing.has(c.id)) return c
    }
    return view[0]
  }

  /** Previews never go below their base size; on big windows they grow with the window's area. */
  function computeScale(): number {
    if (typeof opts.scale === 'number') return Math.max(0.25, opts.scale)
    const raw = Math.sqrt((W * H) / (1280 * 720))
    return Math.min(Math.max(opts.maxScale, 1), Math.max(1, raw))
  }

  function applyScale() {
    k = computeScale()
    root.dataset.vadliScale = k.toFixed(2)
  }

  function dims(t: Tile) {
    if (grid) {
      t.w = t.h = cell
      t.el.style.width = t.el.style.height = `${cell}px`
      return
    }
    const ar = t.item.width / t.item.height
    t.w = ar >= 1 ? t.size : t.size * ar
    t.h = ar >= 1 ? t.size / ar : t.size
    t.el.style.width = `${t.w}px`
    t.el.style.height = `${t.h}px`
  }

  function place(t: Tile) {
    t.el.style.transform = `translate3d(${t.x}px,${t.y}px,0)`
  }

  function setItem(t: Tile, item: VadliItem) {
    t.item = item
    if (t.raised) lower(t)
    t.img.alt = item.name
    t.el.dataset.id = item.id
    t.el.classList.toggle('is-video', item.kind === 'video')
    const badge = t.el.querySelector('.vadli-play')
    if (badge) badge.textContent = item.kind === 'video' && item.duration ? `▶ ${clock(item.duration)}` : '▶'
    t.el.classList.toggle('has-duration', item.kind === 'video' && !!item.duration)
    markTile(t)
    dims(t)
    loadThumb(t)
  }

  function loadThumb(t: Tile) {
    // A load still running for this tile's previous photo is superseded: release its queue slot.
    const cancel = cancelOf.get(t.img)
    if (cancel) {
      cancelOf.delete(t.img)
      cancel()
    }
    // Remember what to load; the picture stays hidden (not the previous item's!) until it arrives.
    t.img.removeAttribute('src')
    t.img.dataset.src = thumbSrc(t)
    t.el.classList.remove('is-failed', 'is-loaded')
    tileOf.set(t.img, t)
    // Grids wait until the cell nears the viewport; the cloud's tiles are all in view, so go straight to the queue.
    if (grid && io) io.observe(t.img)
    else queueLoad(t.img)
  }

  function queueLoad(img: HTMLImageElement) {
    const t = tileOf.get(img)
    const src = img.dataset.src
    if (!t || !src) return
    let errored = false // a real load error (not a skipped or superseded job)
    void loadQ
      .push({
        alive: () => img.isConnected && img.dataset.src === src,
        run: () =>
          new Promise<LoadResult>((resolve) => {
            cancelOf.set(img, () => resolve('cancelled'))
            img.onload = () => {
              cancelOf.delete(img)
              resolve(true)
            }
            img.onerror = () => {
              cancelOf.delete(img)
              errored = true
              resolve(false)
            }
            img.src = src
          }),
      })
      .then((ok) => {
        if (!img.isConnected || img.dataset.src !== src) return
        // A drifting tile whose photo really won't load swaps to another; otherwise mark the cell.
        if (!ok && errored && !grid && view.length > tiles.length) setItem(t, nextItem())
        else if (errored || ok) {
          t.el.classList.toggle('is-failed', !ok)
          t.el.classList.toggle('is-loaded', ok === true) // (the pick circle waits for this)
        }
      })
  }

  /** Thumbnail sized for how big this tile is right now (bigger screens fetch sharper files). */
  function thumbSrc(t: Tile): string {
    return sizedThumb(t.item.thumb, Math.max(t.w, t.h), window.devicePixelRatio || 1)
  }

  function markTile(t: Tile) {
    const on = selected.has(t.item.id)
    t.el.classList.toggle('is-selected', on)
    t.el.setAttribute('aria-selected', String(on))
    t.chk?.setAttribute('aria-pressed', String(on))
  }

  /** Stacking order the tile really has: the CSS lifts picked tiles to 500. */
  const zOf = (t: Tile) => (t.el.classList.contains('is-selected') ? 500 : t.z)

  /** Is a meaningful part of this tile hidden behind a tile in front of it? */
  function isCovered(t: Tile): boolean {
    const area = t.w * t.h
    const mine = tiles.indexOf(t)
    for (let i = 0; i < tiles.length; i++) {
      const o = tiles[i]
      if (o === t) continue
      // In front = higher z-index, or the same z-index but later in the DOM.
      if (zOf(o) < zOf(t) || (zOf(o) === zOf(t) && i < mine)) continue
      const w = Math.min(t.x + t.w, o.x + o.w) - Math.max(t.x, o.x)
      const h = Math.min(t.y + t.h, o.y + o.h) - Math.max(t.y, o.y)
      if (w > 0 && h > 0 && (w * h) / area > 0.05) return true
    }
    return false
  }

  /** First click on a tile that's partly hidden: lift it above its neighbours (the next click expands it). */
  function bringToFront(t: Tile) {
    if (raiseSeq >= 390) {
      // Out of room below the picked-tile layer: drop everything back to its depth order.
      for (const o of tiles) if (o.raised) lower(o)
      raiseSeq = 0
    }
    t.raised = true
    t.z = 100 + ++raiseSeq
    t.el.classList.add('is-raised')
    t.el.style.zIndex = String(t.z)
    t.el.style.opacity = '1'
  }

  /** Put a lifted tile back at its depth-based place in the stack. */
  function lower(t: Tile) {
    t.raised = false
    t.z = Math.round(t.depth * 100)
    t.el.classList.remove('is-raised')
    if (!grid) {
      t.el.style.zIndex = String(t.z)
      t.el.style.opacity = String(0.55 + 0.45 * t.depth)
    }
  }

  function spawn(only?: VadliItem[]) {
    applyScale()
    const n = only ? only.length : grid ? view.length : Math.min(opts.maxTiles, view.length)
    for (let i = 0; i < n; i++) {
      const depth = Math.random()
      const e = el('div', 'vadli-tile')
      const img = el('img', 'vadli-img')
      img.draggable = false
      img.decoding = 'async'
      e.append(img, el('span', 'vadli-play', '▶'))
      // The pick circle: tap it to pick the photo (a tap on the photo itself opens it). It shows once the photo has loaded, not on a blank tile.
      let chk: HTMLButtonElement | undefined
      if (opts.selectable) {
        chk = el('button', 'vadli-check', '✓')
        chk.type = 'button'
        chk.setAttribute('aria-label', 'Pick this photo')
        e.append(chk)
      }
      const z = Math.round(depth * 100)
      if (!grid) {
        e.style.zIndex = String(z)
        e.style.opacity = String(0.55 + 0.45 * depth)
      }
      const dir = Math.random() < 0.5 ? -1 : 1
      const t: Tile = {
        el: e,
        img,
        chk,
        item: only ? only[i] : nextItem(),
        size: (opts.minSize + depth * (opts.maxSize - opts.minSize)) * k,
        depth,
        z,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        vx: dir * (6 + depth * 24) * speed * k,
        vy: rand(-4, 4) * speed * k,
      }
      field.append(e) // attached before its first load is queued, so the queue sees it as live
      setItem(t, t.item)
      t.x = rand(-t.w / 2, Math.max(W - t.w / 2, 1))
      t.y = rand(-t.h / 2, Math.max(H - t.h / 2, 1))
      place(t)
      // Touch: holding a finger on a photo picks it (the way a phone's own Photos does), and starts the "N picked · Done" state. The tap that ends the hold must
      // not then open it; moving the finger (a pan, a scroll) cancels it.
      let hold = 0
      let holdX = 0
      let holdY = 0
      const stopHold = () => {
        clearTimeout(hold)
        hold = 0
      }
      e.addEventListener('pointerdown', (ev) => {
        if (!opts.selectable || ev.pointerType === 'mouse' || !ev.isPrimary || open || editor) return
        holdX = ev.clientX
        holdY = ev.clientY
        stopHold()
        hold = window.setTimeout(() => {
          hold = 0
          if (open || root.classList.contains('vadli--panning')) return
          heldAt = performance.now()
          navigator.vibrate?.(12) // a small tick, where a phone has one
          toggle(t.item.id)
        }, HOLD_MS)
      })
      e.addEventListener('pointermove', (ev) => hold && Math.hypot(ev.clientX - holdX, ev.clientY - holdY) > 10 && stopHold())
      e.addEventListener('pointerup', stopHold)
      e.addEventListener('pointercancel', stopHold)
      e.addEventListener('contextmenu', (ev) => ev.pointerType !== 'mouse' && ev.preventDefault()) // (no "save image" sheet over the hold)
      chk?.addEventListener('click', (ev) => {
        ev.stopPropagation()
        if (performance.now() - heldAt < 700) return // the end of a hold on the circle, which already picked it
        toggle(t.item.id)
      })
      e.addEventListener('click', (ev) => {
        if (performance.now() - heldAt < 700) return // the end of a hold, not a tap
        if (opts.selectable && !open && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) return toggle(t.item.id) // a mouse: Shift-click picks (so does ⌘ on a Mac, Ctrl elsewhere: a Ctrl-click on a Mac is a right-click, with no click at all)
        if (open === t && immersiveOk && t.item.kind !== 'video') return setImmersive(!immersive) // a tap on the open photo (a video keeps its own controls)
        // Drifting cloud: a tile partly hidden behind another comes to the front first; click again to expand.
        if (!grid && !open && isCovered(t)) bringToFront(t)
        else void expand(t.item.id)
      })
      tiles.push(t)
    }
  }

  function setHeader(h: VadliHeader | null) {
    headerState = { ...(h ?? {}) }
    applyHeader()
  }

  /**
   * The heading. In the main view it is the album's title and subtitle. In a picks / shared view it says where you are
   * ("Your picks", with the album's title under it) and a back arrow returns to all the photos.
   */
  function applyHeader() {
    const sub = mode !== 'all'
    const heading = sub ? (mode === 'shared' ? 'Shared selection' : 'Your picks') : (headerState.title ?? '')
    const line = sub ? (items.some((i) => i.group) ? '' : (headerState.title ?? '')) : (headerState.subtitle ?? '') // (a day's name under "Your picks" made the picks look like that day's own)
    titleEl.textContent = heading
    titleEl.hidden = !heading
    subtitleEl.textContent = line
    subtitleEl.hidden = !line
    backBtn.hidden = !sub
    root.classList.toggle('vadli--titled', !!(heading || line))
    root.classList.toggle('vadli--subview', sub)
    measureHead()
  }

  function setTitle(text: string) {
    setHeader({ ...headerState, title: text })
  }

  /** Fill a container with the footer's paragraphs and links (text only, and only safe link schemes). */
  function fillFooter(target: HTMLElement, f: VadliFooter) {
    target.textContent = ''
    for (const para of (f.text ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) target.append(el('p', 'vadli-footer-text', para))
    const links = (f.links ?? []).filter((l) => l.label && /^(https?:|mailto:)/i.test(l.href))
    if (links.length) {
      const row = el('p', 'vadli-footer-links')
      for (const l of links) {
        const a = el('a', '', l.label) as HTMLAnchorElement
        a.href = l.href
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        row.append(a)
      }
      target.append(row)
    }
  }

  function setFooter(f: VadliFooter | null) {
    const has = !!f && (!!f.text?.trim() || !!f.links?.length)
    aboutEl.hidden = !has
    footerBody.textContent = aboutEl.textContent = ''
    if (f && has) {
      fillFooter(footerBody, f)
      aboutEl.append(label('About'))
      const body = el('div', 'vadli-menu-about-body')
      fillFooter(body, f)
      aboutEl.append(body)
    }
    root.classList.toggle('vadli--footed', has)
    if (grid && !editor) layoutGrid()
  }

  // ---- the end of the contact sheet: the menu's links (so the bottom of the page is not a dead end), and sharing the album
  /** The link for the album's current view: its share page when the page provides one (so the link unfurls with a picture). */
  function albumUrl(v: 'cloud' | 'sheet' = layout): string {
    if (opts.shareViewLink) return opts.shareViewLink(v)
    const base = opts.shareBase ?? location.origin + location.pathname
    return buildShare(base, { folders: opts.folders ?? [], view: v === 'sheet' ? 'sheet' : undefined })
  }
  async function shareAlbum() {
    const btn = footerActions.querySelector<HTMLElement>('[data-act="album"]')
    await send(headerState.title || document.title || 'Photo album', albumUrl(), (m) => {
      saySel(m)
      if (btn) {
        btn.textContent = m.length > 28 ? 'Link copied' : m
        window.setTimeout(() => (btn.textContent = 'Share album'), 2200)
      }
    })
  }
  let actionsSig = ''
  function syncFooterActions() {
    const acts: [string, string, () => void][] = []
    if (mode !== 'all') acts.push(['back', `‹ All ${things()}`, () => setMode('all')])
    else if (layout === 'sheet') acts.push(['cloud', 'Cloud view', () => setLayout('cloud')])
    if (opts.selectable) {
      if (selected.size && mode === 'all') acts.push(['picks', `Your picks (${selected.size})`, () => setMode('picks')])
      if (selected.size) {
        acts.push(['share', 'Share picks as a link', () => void shareSelection()])
        acts.push(['zip', 'Download .zip', () => void downloadZip()])
      }
    }
    if (!musicRow.hidden) acts.push(['music', musicBtn.textContent || '♪ Play music', () => musicBtn.click()])
    acts.push(['album', 'Share album', () => void shareAlbum()])
    if (contribute) acts.push(['contribute', contribute.label, () => location.assign(contribute.href)])
    const sig = JSON.stringify(acts.map((a) => a.slice(0, 2)))
    if (sig === actionsSig) return
    actionsSig = sig
    footerActions.textContent = ''
    for (const [key, label, run] of acts) {
      const b = el('button', 'vadli-footer-act', label)
      b.type = 'button'
      b.dataset.act = key
      b.addEventListener('click', run)
      footerActions.append(b)
    }
    if (grid && !editor) layoutGrid() // the footer's height may have changed
  }

  /** Keep the sheet / grid below the title block, and move them again when it changes height. */
  function measureHead() {
    placeUpArrow()
    const h = titleEl.hidden && subtitleEl.hidden ? 0 : Math.ceil(head.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 8)
    if (h === headH) return
    headH = h
    root.style.setProperty('--vadli-head', `${h}px`)
    if (grid && !editor) layoutGrid()
    editor?.resize()
  }

  /**
   * The arrow that leads back from the contact sheet sits in the title band, centred (the way the cloud's arrow is centred at the bottom), level with the
   * title's first line: the lines under it (a date and place) can run the whole width of a phone, but the title is short, so the middle is free beside it.
   * Only if the title itself reaches the middle does the arrow move right, just far enough to clear it (a 16px gap, never past the edge). The band does not
   * scroll, so the arrow covers no photo and is there however far down the sheet is.
   */
  function placeUpArrow() {
    const w = root.clientWidth
    if (!w) return
    const half = 28 // half the chevron's width
    const rr = root.getBoundingClientRect()
    let right = 0
    let y = ''
    if (!titleEl.hidden && titleEl.textContent) {
      const r = document.createRange()
      r.selectNodeContents(titleEl)
      const rects = [...r.getClientRects()].filter((c) => c.width > 0).sort((p, q) => p.top - q.top)
      if (rects.length) {
        const line = rects.filter((c) => c.top < rects[0].top + rects[0].height / 2) // the first line of the title
        right = Math.max(...line.map((c) => c.right)) - rr.left
        y = `${Math.round(rects[0].top - rr.top + rects[0].height / 2 - 20)}px` // the chevron's middle level with that line's middle
      }
    }
    const x = Math.min(Math.max(w / 2, right + 16 + half), w - half - 8)
    root.style.setProperty('--vadli-uparrow-x', `${Math.round(x)}px`)
    if (y) root.style.setProperty('--vadli-uparrow-y', y)
    else root.style.removeProperty('--vadli-uparrow-y')
  }

  /** Lay the tiles out in rows of equal square cells, top to bottom. */
  function layoutGrid() {
    const gap = 10
    const pad = 12
    // The contact sheet packs more in (110px cells); picks get roomier 150px ones.
    const base = layout === 'sheet' && mode === 'all' ? 110 : 150
    let cols = Math.max(2, Math.floor((W - pad * 2 + gap) / (base * k + gap)))
    cell = Math.floor((W - pad * 2 - gap * (cols - 1)) / cols)
    // Picks (and a shared selection) are usually a handful: make them as big as the screen allows, not a few thumbnails in a corner. The columns that give the biggest
    // tile for the room below the heading win, if that beats the usual size (lots of picks keep the usual grid).
    if (mode !== 'all' && tiles.length) {
      const room = Math.max(120, H - headH - pad * 2 - (tabs ? toolbar.offsetHeight : 0))
      let best = cell
      for (let c = 1; c <= Math.min(tiles.length, 12); c++) {
        const rows = Math.ceil(tiles.length / c)
        const size = Math.floor(Math.min((W - pad * 2 - gap * (c - 1)) / c, (room - gap * (rows - 1)) / rows))
        if (size > best + 1) (best = size), (cols = c)
      }
      cell = best
    }
    const x0 = Math.max(pad, Math.floor((W - (cols * cell + gap * (cols - 1))) / 2)) // (centred, when the height is what limits the size)
    tiles.forEach((t, i) => {
      t.x = x0 + (i % cols) * (cell + gap)
      t.y = headH + pad + Math.floor(i / cols) * (cell + gap)
      // The photo that is open is not in its cell: leave it be (collapse() puts it back at the new t.x / t.y). Laying it out
      // here shrank it into its cell under the black backdrop the moment anything changed, e.g. picking it with the ✓.
      if (t === open) return
      dims(t)
      place(t)
    })
    const rows = Math.ceil(tiles.length / cols)
    const end = headH + pad + rows * (cell + gap)
    // The closing note sits under the last row (the editor's canvas has none; the menu carries it there)
    footerEl.style.transform = `translate3d(0,${end}px,0)`
    footerH = editor ? 0 : footerEl.offsetHeight
    // Room under the last row (and the note) for the docked selection bar.
    spacer.style.transform = `translate3d(0,${end + footerH + 56 + (tabs ? toolbar.offsetHeight : 0)}px,0)`
  }

  function recycle(t: Tile) {
    if (view.length > tiles.length) setItem(t, nextItem())
  }

  /** A tile that has left the screen comes back in from the opposite side (with the next photo). */
  function wrap(t: Tile) {
    if (t.x > W) (t.x = -t.w), recycle(t)
    else if (t.x + t.w < 0) (t.x = W), recycle(t)
    if (t.y > H) (t.y = -t.h), recycle(t)
    else if (t.y + t.h < 0) (t.y = H), recycle(t)
  }

  // ---- dragging the cloud: it follows the finger (nearer, bigger tiles travel further, for depth) and a flick keeps gliding
  let flingX = 0
  let flingY = 0
  /** How far a tile travels for a given drag: from about half to a bit over one times, by depth. */
  const parallax = (t: Tile) => 0.45 + t.depth * 0.9
  function panBy(dx: number, dy: number) {
    for (const t of tiles) {
      t.x += dx * parallax(t)
      t.y += dy * parallax(t)
      wrap(t)
      place(t)
    }
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min((now - last) / 1000, 0.1)
    last = now
    if (open || grid) return
    if (flingX || flingY) {
      panBy(flingX * dt, flingY * dt)
      const decay = Math.exp(-3.2 * dt)
      flingX *= decay
      flingY *= decay
      if (Math.hypot(flingX, flingY) < 12) flingX = flingY = 0
    }
    if (!speed) return
    for (const t of tiles) {
      t.x += t.vx * dt
      t.y += t.vy * dt
      wrap(t)
      place(t)
    }
  }

  function say(msg: string) {
    note.textContent = msg
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => (note.textContent = ''), 2200)
  }

  function shareUrl(id: string) {
    const item = byId.get(id)
    if (item && opts.shareLink) return opts.shareLink(item)
    const base = opts.shareBase ?? location.origin + location.pathname
    return buildShare(base, { folders: opts.folders ?? [], file: id })
  }

  const hashParts = () => location.hash.replace(/^#/, '').split('&').filter(Boolean)

  /** Set or clear the open item (`m=`), leaving a shared selection (`s=`) in place. */
  function setHash(id: string | null) {
    if (!opts.syncUrl || applying) return
    const parts = hashParts().filter((p) => !p.startsWith('m='))
    if (id) parts.push(`m=${id}`)
    const url = new URL(location.href)
    url.hash = parts.join('&')
    history.pushState(null, '', url)
  }

  function dropSharedFromUrl() {
    if (!opts.syncUrl) return
    const url = new URL(location.href)
    url.hash = hashParts().filter((p) => !p.startsWith('s=')).join('&')
    history.replaceState(null, '', url)
  }

  async function expand(id: string) {
    if (destroyed) return
    setMenu(false)
    let item = byId.get(id)
    if (!item && opts.apiKey) {
      try {
        item = (await getFile(id, { apiKey: opts.apiKey })) ?? undefined
      } catch (e) {
        return fail(e)
      }
      if (item) {
        byId.set(id, item)
        items = [...items, item]
        syncCount()
      }
    }
    if (!item) return fail(new Error('That item is not available'))
    if (open?.item.id === id) return
    if (open) collapse(false)
    if (!tiles.length) return

    let t = tiles.find((x) => x.item.id === id)
    if (!t) {
      // Share link to something not currently drifting: borrow the front-most tile.
      t = tiles.reduce((a, b) => (b.depth > a.depth ? b : a))
      setItem(t, item)
    }
    open = t
    dismissCoach()
    root.classList.add('vadli--open')
    t.el.classList.add('is-open')

    title.textContent = opts.showName === false ? '' : item.name // the bar's caption (the picture's alt text stays, for screen readers)
    dlLink.href = item.download ?? `https://drive.google.com/uc?export=download&id=${item.id}`
    dlLink.hidden = !(item.download ?? item.page)
    syncPickBtn()
    bar.classList.add('is-on')

    layoutOpen(t, item)
    syncNav()
    wakeArrows()
    if (immersiveOk && item.kind !== 'video') window.setTimeout(() => open === t && showCoach('Tap the photo for full screen', 'vadli:coach-fullscreen', 4500), 700)

    const big = new Image()
    big.onload = () => {
      if (open === t) t!.img.src = item!.full
    }
    big.src = item.full

    if (item.kind === 'video' && item.video) mountVideo(t, item)
    setHash(id)
    opts.onExpand?.(item)
  }

  /**
   * Size and place the open photo: as big as it can be without being cropped, on a black backdrop, below the bar with its buttons (edge to edge on a
   * phone, a hair of margin on a big screen). Immersive: the whole box, no bar.
   */
  function layoutOpen(t: Tile, item: VadliItem) {
    const ar = item.width / item.height
    const top = immersive ? 0 : Math.max(56, Math.ceil(bar.getBoundingClientRect().bottom - root.getBoundingClientRect().top) + 6) // (relative to this box, which may start part-way down the page)
    const availH = immersive ? H : Math.max(120, H - top - 10)
    const availW = immersive || W <= 640 ? W : W * 0.96
    const w = Math.min(availW, availH * ar)
    const h = w / ar
    t.el.style.width = `${w}px`
    t.el.style.height = `${h}px`
    // In the scrolling grid, centre on what's currently in view.
    t.el.style.transform = `translate3d(${field.scrollLeft + (W - w) / 2}px,${field.scrollTop + top + (availH - h) / 2}px,0)`
    root.style.setProperty('--vadli-open-mid', `${Math.round(top + availH / 2)}px`) // the photo's own middle: the previous / next arrows float level with it
  }

  // ---- immersive (touch screens): tap the open photo and the bar and arrows go, leaving the photo on black; where the browser has a Fullscreen API
  // (Android, iPad; not an iPhone, which allows it for a video only) it takes the whole screen too. Tap again, Esc or the back gesture return.
  let immersive = false
  const fullscreenOk = () => typeof document !== 'undefined' && !!document.fullscreenEnabled && typeof root.requestFullscreen === 'function'
  function setImmersive(on: boolean, fromBrowser = false) {
    if (on === immersive || (on && !open)) return
    immersive = on
    root.classList.toggle('vadli--immersive', on)
    if (open) layoutOpen(open, open.item)
    opts.onImmersive?.(on)
    if (on) {
      if (fullscreenOk()) void root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
      window.setTimeout(() => immersive && showCoach('Tap to bring the controls back', 'vadli:coach-immersive', 3500), 500)
    } else {
      dismissCoach()
      if (!fromBrowser && document.fullscreenElement === root) void document.exitFullscreen().catch(() => {})
    }
  }
  const onFullscreenChange = () => {
    if (immersive && document.fullscreenElement !== root) setImmersive(false, true) // the back gesture / Esc took the browser out of it: take the controls back
  }
  document.addEventListener('fullscreenchange', onFullscreenChange)

  function mountVideo(t: Tile, item: VadliItem) {
    const v = document.createElement('video')
    v.className = 'vadli-video'
    v.controls = true
    v.playsInline = true
    v.preload = 'metadata'
    v.poster = item.thumb
    const vo = opts.video ?? {}
    v.muted = vo.muted === true
    const loop = vo.loop ?? 'short'
    if (loop === true) v.loop = true
    else if (loop === 'short') {
      // short clips (a booth boomerang) loop; decided once the real length is known (Drive's own figure, if we have it, applies at once)
      v.loop = !!item.duration && item.duration <= 15
      v.addEventListener('loadedmetadata', () => { v.loop = v.duration <= 15 }, { once: true })
    }
    v.src = item.video!
    if (vo.autoplay !== false) {
      // play() now, not on `canplay`: with preload="metadata" Safari fetches nothing more until it is asked to play, so waiting for
      // `canplay` never ended. The click that opened it allows sound; a browser that still refuses (a shared link opened cold)
      // leaves it waiting for the play button.
      void v.play().catch(() => {})
    }
    // Drive's own player instead, when this one cannot play it: at once if it errors, and also if it never even learns what the file is (a stalled load
    // that neither plays nor fails showed a black frame with a spinner for ever).
    const toEmbed = () => {
      if (!item.embed || !t.el.contains(v)) return
      const f = document.createElement('iframe')
      f.className = 'vadli-video'
      f.src = item.embed
      f.allow = 'autoplay; fullscreen'
      f.allowFullscreen = true
      v.replaceWith(f)
    }
    v.addEventListener('error', toEmbed)
    if (item.embed) {
      // (only a load that is under way: a browser that holds back loading until the play button is pressed, such as low-power mode, is left alone)
      const stalled = window.setTimeout(() => v.readyState === 0 && v.networkState === HTMLMediaElement.NETWORK_LOADING && toEmbed(), VIDEO_STALL_MS)
      v.addEventListener('loadedmetadata', () => clearTimeout(stalled), { once: true })
    }
    t.el.append(v)
    t.el.querySelector('.vadli-play')?.setAttribute('hidden', '')
  }

  function collapse(sync = true) {
    const t = open
    if (!t) return
    open = null
    syncNav()
    queueMicrotask(() => !open && immersive && setImmersive(false)) // closed for good (not a step to the next photo, nor a re-fit after a resize)
    t.el.querySelectorAll('.vadli-video').forEach((v) => {
      if (v instanceof HTMLVideoElement) v.pause()
      v.remove()
    })
    t.el.querySelector('.vadli-play')?.removeAttribute('hidden')
    t.img.src = thumbSrc(t)
    t.el.classList.remove('is-open')
    root.classList.remove('vadli--open')
    bar.classList.remove('is-on')
    dims(t)
    place(t)
    if (sync) setHash(null)
    opts.onCollapse?.()
  }

  /** Previous / next photo while one is open, in the order of the view that is showing. */
  function step(dir: 1 | -1) {
    if (!open || view.length < 2) return
    const i = view.findIndex((x) => x.id === open!.item.id)
    const next = view[(i + dir + view.length) % view.length]
    if (next) void expand(next.id)
  }
  function syncNav() {
    const on = !!open && view.length > 1
    prevBtn.hidden = nextBtn.hidden = !on
    syncShareTop() // (what a tap on Share sends is the open photo while there is one)
  }
  prevBtn.addEventListener('click', () => step(-1))
  nextBtn.addEventListener('click', () => step(1))

  // ---- selection

  function loadPicks() {
    try {
      const raw = JSON.parse(localStorage.getItem(storeKey) ?? '[]')
      if (Array.isArray(raw)) for (const id of raw) if (isDriveId(id) && byId.has(id)) selected.add(id)
    } catch {
      /* storage blocked or corrupt: start empty */
    }
  }

  function changed() {
    try {
      localStorage.setItem(storeKey, JSON.stringify([...selected]))
    } catch {
      /* storage blocked: picks last for this visit only */
    }
    for (const t of tiles) markTile(t)
    editor?.refreshPicks()
    syncEditUi()
    syncPickBtn()
    syncSelBar()
    opts.onSelectionChange?.([...selected])
  }

  /** Pick / unpick. */
  function toggle(id: string) {
    if (!opts.selectable || !byId.has(id)) return
    if (!selected.delete(id)) selected.add(id)
    changed()
  }

  function syncPickBtn() {
    const on = !!open && selected.has(open.item.id)
    pickBtn.setAttribute('aria-label', on ? 'Selected' : 'Select')
    pickBtn.title = on ? 'Selected (tap to unselect)' : 'Select'
    pickBtn.setAttribute('aria-pressed', String(on))
    pickBtn.classList.toggle('is-on', on)
  }

  function computeView(): VadliItem[] {
    const ids = mode === 'shared' ? sharedIds : mode === 'picks' ? [...selected] : null
    return ids ? ids.map((id) => byId.get(id)).filter((i): i is VadliItem => !!i) : scope()
  }

  /** What the album is made of, as a plural: photos, videos, or items for a mix. */
  const things = () => nounFor(scope().length)
  const nounFor = (total: number, pool: VadliItem[] = scope()) => {
    const videos = pool.filter((i) => i.kind === 'video').length
    return videos === 0 ? (total === 1 ? 'photo' : 'photos') : videos === total ? (total === 1 ? 'video' : 'videos') : total === 1 ? 'item' : 'items'
  }
  /** "449 photos" (or videos / items), or "8 of 449 photos" in a picks / shared view. */
  function syncCount() {
    const total = scope().length
    const noun = nounFor(total)
    const n = total.toLocaleString()
    handleLabel.textContent = total ? `${n} ${noun}` : 'Photos'
    handle.setAttribute('aria-label', total ? `Show all ${n} ${noun}` : 'Show all photos')
    // the words that name the album's contents follow it: an album of videos says "Select videos", "‹ All videos"
    backBtn.setAttribute('aria-label', `Back to all ${noun}`)
    backBtn.title = `Back to all ${noun}`
    syncToolbar()
    countEl.hidden = !opts.showCount || !total
    if (countEl.hidden) return
    const shown = editor ? editor.shown : view.length
    // The picks (and a shared selection) are from the whole album, whatever day is showing: "3 of 498 items", not "3 of 49 videos"
    countEl.textContent =
      mode === 'all'
        ? shown === total ? `${n} ${noun}` : `${shown.toLocaleString()} of ${n} ${noun}`
        : `${shown.toLocaleString()} of ${items.length.toLocaleString()} ${nounFor(items.length, items)}`
  }

  function syncSelBar() {
    syncCount()
    const show = opts.selectable && (selected.size > 0 || mode !== 'all')
    selBar.classList.toggle('is-on', !!show)
    selLabel.textContent =
      mode === 'shared' ? `Shared selection (${view.length})` : mode === 'picks' ? `Your picks (${selected.size})` : `Selected (${selected.size})`
    viewBtn.textContent = mode === 'all' ? 'View picks' : 'Show all'
    saveBtn.hidden = mode !== 'shared'
    shareSelBtn.hidden = zipBtn.hidden = clearBtn.hidden = mode === 'shared' || selected.size === 0
    viewBtn.hidden = mode === 'all' && selected.size === 0
    menuBadge.textContent = String(selected.size)
    menuBadge.hidden = selected.size === 0
    menuBtn.setAttribute('aria-label', selected.size ? `Menu, ${selected.size} selected` : 'Menu')
    syncToolbar()
  }

  // ---- menu, select mode, music

  function setMenu(on: boolean) {
    if (on && open) return // the expanded photo has its own bar
    menuOpen = on
    root.classList.toggle('vadli--menuopen', on)
    menu.classList.toggle('is-open', on)
    scrim.classList.toggle('is-open', on)
    menuBtn.classList.toggle('is-on', on)
    menuBtn.setAttribute('aria-expanded', String(on))
  }

  /** Keep the header icons in step with the view, Select mode, the picks and the music. */
  function syncToolbar() {
    setIcon(tbView, layout === 'cloud' ? 'grid' : 'cloud', layout === 'cloud' ? 'Contact sheet' : 'Cloud', layout === 'cloud' ? 'Sheet' : 'Cloud') // shows where a tap goes
    // (no Select button any more: a photo's own circle picks it, and the first pick starts the "N picked · Done" state: see toggle())
    const sub = mode !== 'all'
    tbPicks.hidden = !opts.selectable || (!selected.size && !sub)
    tbPicks.classList.toggle('is-on', sub)
    setIcon(tbPicks, 'picks', sub ? `Back to all ${things()}` : 'View picks', sub ? 'All' : 'Picks')
    tbBadge.textContent = String(selected.size)
    tbBadge.hidden = !selected.size
    tbMusic.hidden = musicRow.hidden
    syncShareTop()
    syncFooterActions()
  }

  const playable = (u: unknown): u is string => {
    if (typeof u !== 'string') return false
    try {
      const x = new URL(u, location.href)
      return x.protocol === 'https:' || x.hostname === 'localhost' || x.hostname === '127.0.0.1'
    } catch {
      return false
    }
  }

  function onPlayerChange(st: PlayerState) {
    menuBtn.classList.toggle('is-playing', st.playing)
    const word = opts.soundtrackLabel ?? 'music'
    tbMusic.classList.toggle('is-on', st.playing)
    window.setTimeout(syncFooterActions, 0) // after the music button's own label has changed
    setIcon(tbMusic, 'music', st.failed ? 'Couldn’t play: tap to retry' : st.playing ? `Pause ${opts.soundtrackLabel ?? 'music'}` : `Play ${opts.soundtrackLabel ?? 'music'}`, st.failed ? 'Retry' : st.playing ? 'Pause' : 'Play')
    musicBtn.textContent = st.failed ? '♪ Couldn’t play: tap to retry' : st.playing ? `♪ Pause ${word}` : `♪ Play ${word}`
    musicNow.textContent = st.track ? `${st.track.title} — ${st.track.artist}` : ''
    musicNext.hidden = !st.track
    if ('mediaSession' in navigator) {
      // Lock-screen / headset controls and "now playing" on phones.
      if (st.track) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: st.track.title,
          artist: st.track.artist,
          artwork: st.track.artwork ? [{ src: st.track.artwork, sizes: '300x300', type: 'image/jpeg' }] : [],
        })
      }
      navigator.mediaSession.playbackState = st.playing ? 'playing' : 'paused'
    }
  }

  function setupMusic(list: SoundtrackTrack[]) {
    if (destroyed || !list.length) return
    player = createPlayer(list, { onChange: onPlayerChange })
    musicRow.hidden = false
    syncToolbar()
    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession
      ms.setActionHandler('play', () => player?.toggle())
      ms.setActionHandler('pause', () => player?.pause())
      ms.setActionHandler('nexttrack', () => player?.next())
    }
  }

  async function loadSoundtrack() {
    const src = opts.soundtrack
    if (!src) return
    try {
      const raw = Array.isArray(src) ? src : await (await fetch(src)).json()
      const list = (Array.isArray(raw) ? raw : []).filter(
        (t): t is SoundtrackTrack => !!t && typeof t.title === 'string' && playable(t.preview),
      )
      if (!list.length) throw new Error('no playable tracks')
      setupMusic(list)
    } catch (e) {
      opts.onError?.(new Error(`soundtrack could not be loaded (${(e as Error).message})`))
    }
  }

  function applyMusicLink() {
    musicLink.hidden = true
    if (!opts.soundtrackLink) return
    const embed = appleMusicEmbed(opts.soundtrackLink)
    if (embed) {
      musicLink.href = embed.url.replace('https://embed.music.apple.com', 'https://music.apple.com')
      musicLink.hidden = false
    } else queueMicrotask(() => opts.onError?.(new Error('soundtrackLink must be an Apple Music link (https://music.apple.com/…)')))
  }
  applyMusicLink()

  /** Picks, shared selections and the contact sheet are still grids; only the plain cloud drifts. */
  function setupGrid() {
    io?.disconnect()
    grid = mode !== 'all' || layout === 'sheet'
    root.classList.toggle('vadli--grid', grid)
    root.classList.toggle('vadli--sheet', layout === 'sheet' && mode === 'all')
    cloudBtn.setAttribute('aria-pressed', String(layout === 'cloud'))
    sheetBtn.setAttribute('aria-pressed', String(layout === 'sheet'))
    cloudBtn.classList.toggle('is-on', layout === 'cloud')
    sheetBtn.classList.toggle('is-on', layout === 'sheet')
    syncToolbar()
    io = grid
      ? new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              if (!e.isIntersecting) continue
              io?.unobserve(e.target)
              queueLoad(e.target as HTMLImageElement)
            }
          },
          { root: field, rootMargin: '600px 0px' },
        )
      : undefined
  }

  // ---- the sheet editor (fabric.js): contact sheet and picks view

  const coarse = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches

  /** Fetch a photo's picture for the editor: through the same throttle-safe queue as every other thumbnail. */
  function loadSheetImage(id: string, px: number, needed: () => boolean): Promise<HTMLImageElement | null> {
    const item = byId.get(id)
    if (!item) return Promise.resolve(null)
    const src = sizedThumb(item.thumb, px, window.devicePixelRatio || 1)
    return new Promise((resolve) => {
      void loadQ
        .push({
          alive: needed,
          run: () =>
            new Promise<LoadResult>((res) => {
              const img = new Image()
              img.decoding = 'async'
              img.onload = () => {
                resolve(img)
                res(true)
              }
              img.onerror = () => res(false)
              img.src = src
            }),
        })
        .then((ok) => {
          if (!ok) resolve(null)
        })
    })
  }

  const sheetKey = () =>
    mode === 'shared' ? null : `vadli:${mode === 'picks' ? 'sheet-picks' : 'sheet'}:${sourceKey}`

  function stopEditor() {
    editorGen++
    editor?.destroy()
    editor = null
    clearTimeout(armedReset)
    root.classList.remove('vadli--editor')
    editBar.hidden = true
    menuReset.hidden = true
    }

  async function startEditor() {
    const gen = ++editorGen
    editor?.destroy()
    editor = null
    root.classList.add('vadli--editor')
    menuReset.hidden = false
    if (view.length) spawn([view[0]]) // one hidden tile: what a double-tap / Open expands in place
    if (tiles[0]) tiles[0].el.classList.add('is-viewer')
    syncEditUi()
    if (!view.length) return
    try {
      const ed = await createSheetEditor(sheetHost, view.map((i) => ({ id: i.id, width: i.width, height: i.height })), {
        cell: (layout === 'sheet' && mode === 'all' ? 110 : 150) * k,
        accent: getComputedStyle(root).getPropertyValue('--vadli-accent').trim() || '#7aa2ff',
        touch: coarse,
        storageKey: sheetKey(),
        loadImage: loadSheetImage,
        maxLoaded: opts.sheetMaxLoaded,
        isPicked: (id) => selected.has(id),
        onPick: (id) => toggle(id),
        // a deleted photo is out of the sheet: it must not stay picked (a count and a zip entry you can no longer see)
        onDelete: (ids) => {
          for (const id of ids) selected.delete(id)
          changed()
        },
        onActive: () => syncEditUi(),
        onOpen: (id) => void expand(id),
        onChange: () => {
          syncEditUi()
          syncCount()
        },
      })
      if (gen !== editorGen || destroyed) {
        ed.destroy()
        return
      }
      editor = ed
      syncEditUi()
      syncCount()
    } catch (e) {
      if (gen !== editorGen) return
      // fabric isn't available: carry on with the plain still grid
      editorFailed = true
      opts.onError?.(new Error(`the sheet editor could not load (${(e as Error).message}); showing the plain grid`))
      for (const t of tiles.splice(0)) t.el.remove()
      stopEditor()
      setupGrid()
      if (view.length) spawn()
      layoutGrid()
    }
  }

  /** Spawn the tiles for the current view, or start the editor for the grid views. */
  function populate() {
    // The editor is for the picks view; the contact sheet (every photo) and a shared selection stay the plain grid.
    if (grid && !editorFailed && (opts.editor === 'all' || (opts.editor !== false && mode === 'picks'))) {
      void startEditor()
      return
    }
    stopEditor()
    if (view.length) spawn()
    if (grid) layoutGrid()
  }

  /** The edit bar shows what can be done with the current selection. */
  function syncEditUi() {
    const on = root.classList.contains('vadli--editor')
    const ids = editor?.activeIds() ?? []
    editBar.hidden = !on || !editor
    ebOpen.hidden = ids.length !== 1
    ebPick.hidden = !ids.length || !opts.selectable
    ebBigger.hidden = ebSmaller.hidden = ebDelete.hidden = ebDone.hidden = !ids.length
    // Restore shows only for a photo that has been changed: its presence says "this one is edited"
    ebRestore.hidden = !ids.some((id) => editor?.isEdited(id))
    if (ids.length) {
      const allPicked = ids.every((id) => selected.has(id))
      ebPick.textContent = allPicked ? '✓ Picked' : '✓ Pick'
      ebPick.classList.toggle('is-on', allPicked)
    }
    const edited = editor?.edited ?? 0
    editHint.textContent = ids.length
      ? `${ids.length} selected`
      : edited
        ? `${edited} edited · Reset puts everything back`
        : coarse
          ? 'Tap a photo to select it · swipe to scroll'
          : 'Drag a photo to move it · corners resize · wheel scrolls'
    // Reset says how much there is to undo, and lights up once there is something
    ebReset.textContent = armedReset ? 'Tap again to reset' : edited ? `Reset (${edited} edited)` : 'Reset'
    ebReset.classList.toggle('is-armed', !!armedReset)
    ebReset.classList.toggle('is-hot', !armedReset && edited > 0)
    menuReset.textContent = armedReset ? 'Tap again to reset the sheet' : edited ? `Reset sheet layout (${edited} edited)` : 'Reset sheet layout'
    menuReset.classList.toggle('is-armed', !!armedReset)
    menuReset.classList.toggle('is-hot', !armedReset && edited > 0)
  }

  /** Reset puts every photo back in the plain grid, so it asks twice (inline, no pop-up). */
  function resetClicked() {
    if (!editor) return
    if (!armedReset) {
      armedReset = window.setTimeout(() => {
        armedReset = 0
        syncEditUi()
      }, 3500)
      syncEditUi()
      return
    }
    clearTimeout(armedReset)
    armedReset = 0
    editor.reset()
    syncEditUi()
    syncCount()
    setMenu(false)
  }

  /** Rebuild the cloud from the current mode (resets drift positions). */
  function rebuild() {
    if (open) collapse(false)
    for (const t of tiles.splice(0)) t.el.remove()
    setupGrid()
    field.scrollTop = 0
    view = computeView()
    queue = grid ? [...view].reverse() : shuffle([...view]) // the cloud is shuffled; a grid keeps the album's order (next / previous follow it)
    populate()
    syncSelBar()
  }

  function writeViewHash() {
    if (!opts.syncUrl) return
    const url = new URL(location.href)
    const parts = hashParts().filter((p) => !p.startsWith('v='))
    if (layout === 'sheet') parts.push('v=sheet')
    url.hash = parts.join('&')
    history.replaceState(null, '', url)
  }

  function setLayout(v: 'cloud' | 'sheet') {
    if (layout === v && mode === 'all') return
    layout = v
    writeViewHash()
    setMode('all')
    // Picking has no visible control, so say how once, after the other first-visit hints have had their turn
    if (v === 'sheet' && opts.selectable) {
      window.setTimeout(() => layout === 'sheet' && mode === 'all' && !open && showCoach(touchUi ? 'Tap the circle on a photo to pick it' : 'Click the circle on a photo to pick it', 'vadli:coach-pick', 6000), 7000)
    }
  }

  function setMode(m: typeof mode) {
    wakeArrows() // a new view: the arrows are back at full strength, and the 15 seconds start again
    if (m === 'picks' && !selected.size) m = 'all'
    if (mode === 'shared' && m !== 'shared') dropSharedFromUrl()
    mode = m
    applyHeader()
    syncToolbar()
    rebuild()
  }

  function saySel(msg: string, ms = 2400) {
    selNote.textContent = msg
    clearTimeout(selTimer)
    if (ms) selTimer = window.setTimeout(() => (selNote.textContent = ''), ms)
  }

  async function send(title: string, url: string, say_: (m: string) => void) {
    try {
      if (navigator.share) await navigator.share({ title, url })
      else {
        await navigator.clipboard.writeText(url)
        say_('Link copied')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') say_(url) // clipboard blocked: show it for manual copy
    }
  }

  async function shareSelection() {
    if (!selected.size) return
    const ids = [...selected]
    const base = opts.shareBase ?? location.origin + location.pathname
    const url = buildShare(base, { folders: opts.folders ?? [], selection: ids })
    await send('Picks', url, saySel)
    if (ids.length > MAX_SHARED_SELECTION) saySel(`Link carries the first ${MAX_SHARED_SELECTION} of ${ids.length}`, 5000)
  }

  /** Zip the picked photos (videos are skipped: too big to hold in memory; download them one by one). */
  async function downloadZip() {
    if (busy || !selected.size) return
    const picks = [...selected].map((id) => byId.get(id)).filter((i): i is VadliItem => !!i)
    const images = picks.filter((i) => i.kind === 'image')
    // Photos whose images send no CORS headers (Google Photos albums) show fine but a script can't read them.
    const photos = images.filter((i) => i.corsFetch !== false)
    const skippedUnzippable = images.length - photos.length
    const skippedVideos = picks.length - images.length
    if (!photos.length) {
      return saySel(
        skippedUnzippable ? "These photos can't be zipped here; download them one at a time from the open view" : 'Videos are downloaded one at a time from the open view',
      )
    }
    busy = true
    zipBtn.disabled = true
    const files: { name: string; data: Uint8Array }[] = []
    let next = 0
    let failed = 0
    const worker = async () => {
      while (next < photos.length) {
        const item = photos[next++]
        try {
          const res = await fetch(opts.zipOriginals ? (item.original ?? item.full) : item.full)
          if (!res.ok) throw new Error(String(res.status))
          files.push({ name: item.name, data: new Uint8Array(await res.arrayBuffer()) })
        } catch {
          failed++
        }
        saySel(`Preparing ${files.length + failed}/${photos.length}…`, 0)
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if (files.length) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(makeZip(files))
      a.download = 'vadli-picks.zip'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    }
    const bits = [`Zipped ${files.length}`]
    if (failed) bits.push(`${failed} failed`)
    if (skippedVideos) bits.push(`${skippedVideos} video${skippedVideos > 1 ? 's' : ''} skipped`)
    if (skippedUnzippable) bits.push(`${skippedUnzippable} can't be zipped`)
    saySel(bits.join(', '), 6000)
    busy = false
    zipBtn.disabled = false
  }

  // ---- Share: the photos and videos themselves, through the phone's share sheet (Messages is one of its choices)
  const canShareFiles = () => typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  const EXT: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/gif': '.gif', 'image/heic': '.heic', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' }
  /** The target of a share: the open photo, else what is picked, in the order it was picked. */
  const shareTargets = (): VadliItem[] => (open ? [open.item] : [...selected].map((id) => byId.get(id)).filter((i): i is VadliItem => !!i))
  /** Fetch one item as a File, once; a video too big (or a photo a script cannot read) is sent as a link instead. */
  function prepareShare(item: VadliItem): Promise<Prepared> {
    let p = shareCache.get(item.id)
    if (p) return p
    p = (async (): Promise<Prepared> => {
      const url = item.kind === 'video' ? item.video : item.full
      if (!url || item.corsFetch === false || (item.kind === 'video' && (item.duration ?? 0) > 120)) return { link: true }
      const ctl = new AbortController()
      try {
        const res = await fetch(url, { signal: ctl.signal })
        if (!res.ok) throw new Error(String(res.status))
        if (Number(res.headers.get('content-length') ?? 0) > SHARE_MAX_BYTES) {
          ctl.abort()
          return { link: true }
        }
        const blob = await res.blob()
        if (blob.size > SHARE_MAX_BYTES) return { link: true }
        const type = blob.type || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg')
        const name = /\.[A-Za-z0-9]{2,5}$/.test(item.name) ? item.name : item.name + (EXT[type] ?? '')
        shareReady.add(item.id)
        return { file: new File([blob], name, { type }) }
      } catch {
        shareCache.delete(item.id) // a network hiccup: try again next time
        return { link: true }
      }
    })()
    shareCache.set(item.id, p)
    return p
  }
  /** Start fetching what a tap on Share would send, so the share sheet can open the instant it is tapped (a browser only allows it right after a tap). */
  function prefetchShare() {
    if (!canShareFiles()) return
    const want = shareTargets().slice(0, SHARE_MAX_ITEMS)
    const keep = new Set(want.map((i) => i.id))
    for (const id of [...shareCache.keys()]) if (!keep.has(id)) {
      shareCache.delete(id)
      shareReady.delete(id)
    }
    for (const item of want) void prepareShare(item)
  }
  function syncShareTop() {
    const n = selected.size
    shareBadge.textContent = String(n)
    shareBadge.hidden = n === 0
    const noun = things()
    shareTop.setAttribute('aria-label', n ? `Share ${n} ${n === 1 ? noun.replace(/s$/, '') : noun}` : 'Share this album')
    shareTop.title = shareTop.getAttribute('aria-label') ?? 'Share'
    prefetchShare()
  }
  /** A line under the share icon; `ms` 0 keeps it until the next one. */
  function sayShare(msg: string, ms = 4500) {
    shareNote.textContent = msg
    shareNote.hidden = !msg
    clearTimeout(shareNoteTimer)
    if (msg && ms) shareNoteTimer = window.setTimeout(() => (shareNote.hidden = true), ms)
  }
  async function shareFiles() {
    const targets = shareTargets()
    if (!targets.length) return void shareAlbum() // nothing picked: the album's link
    if (!canShareFiles()) return void (open ? shareLink() : shareSelection()) // this browser cannot send files: the link, as before
    const batch = targets.slice(0, SHARE_MAX_ITEMS)
    const pending = batch.some((i) => !shareReady.has(i.id))
    if (pending) sayShare(batch.length > 1 ? `Preparing ${batch.length}…` : 'Preparing…', 0)
    const prepared = await Promise.all(batch.map(prepareShare))
    const files = prepared.flatMap((p) => ('file' in p ? [p.file] : []))
    const links = batch.filter((_, i) => 'link' in prepared[i]).map((i) => shareUrl(i.id))
    const album = titleEl.textContent || 'Photos'
    const data: ShareData = { title: files.length === 1 ? files[0].name : album }
    if (files.length && navigator.canShare({ files })) data.files = files
    else links.push(...batch.filter((_, i) => 'file' in prepared[i]).map((i) => shareUrl(i.id))) // the browser would not take them: links instead
    if (links.length) data.text = [album, ...links].join('\n')
    try {
      await navigator.share(data)
      sayShare(targets.length > SHARE_MAX_ITEMS ? `Sent the first ${SHARE_MAX_ITEMS} of ${targets.length}: send the rest in another go` : '')
    } catch (e) {
      const name = (e as Error).name
      if (name === 'AbortError') return sayShare('')
      // the tap's permission ran out while the files were fetched: they are ready now, so the next tap sends at once
      sayShare(name === 'NotAllowedError' ? 'Ready: tap Share to send' : 'Could not share')
    }
  }

  /** Share the open photo as a link (the fallback where a browser cannot send files). */
  async function shareLink() {
    if (!open) return
    const url = shareUrl(open.item.id)
    try {
      if (navigator.share) await navigator.share({ title: open.item.name, url })
      else {
        await navigator.clipboard.writeText(url)
        say('Link copied')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') say(url) // clipboard blocked: show it for manual copy
    }
  }

  function applyHash() {
    const { file } = parseShare(location)
    applying = true
    const done = () => (applying = false)
    if (file) void expand(file).finally(done)
    else {
      collapse(false)
      done()
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (!keysAreMine()) return
    // scroll keys: from the cloud they lead into the sheet; in the sheet they scroll it (the page has no focus to do it natively)
    if (explore && !open && !menuOpen && !editor && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      const onButton = !!t && !!t.closest?.('button, a, [role="button"]') // Space and Enter belong to a focused button
      const down = e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'End' || (e.key === ' ' && !e.shiftKey && !onButton)
      const up = e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Home' || (e.key === ' ' && e.shiftKey && !onButton)
      if (!typing && (down || up)) {
        if (layout === 'cloud') {
          if (down && canLeadOn()) {
            e.preventDefault()
            openSheetFromHandle()
          }
          return
        }
        if (grid) {
          e.preventDefault()
          const page = Math.round(field.clientHeight * 0.9)
          if (e.key === 'End') field.scrollTo({ top: field.scrollHeight, behavior: 'smooth' })
          else if (e.key === 'Home') field.scrollTo({ top: 0, behavior: 'smooth' })
          else field.scrollBy({ top: (down ? 1 : -1) * (e.key.startsWith('Arrow') ? 80 : page), behavior: 'smooth' })
          return
        }
      }
    }
    if (open && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) {
      e.preventDefault()
      step(e.key === 'ArrowRight' ? 1 : -1)
      return
    }
    if (e.key !== 'Escape') return
    if (menuOpen) setMenu(false)
    else if (immersive) setImmersive(false)
    else if (open) collapse()
    else if (editor?.activeIds().length) editor.clearActive()
  }
  const onPop = () => opts.syncUrl && applyHash()
  const headRo = new ResizeObserver(() => measureHead()) // the title wraps differently as the window changes
  headRo.observe(head)
  const tbRo = new ResizeObserver(() => {
    root.style.setProperty('--vadli-tb-w', `${(tabs ? 52 : toolbar.offsetWidth + 8) + 32}px`) // the heading stays clear of the icons (a gap each side); the share icon is always up there, far right
    if (tabs) {
      root.style.setProperty('--vadli-tabs-h', `${toolbar.offsetHeight}px`) // everything docked to the bottom sits above the bar, however tall it is (home indicator, landscape)
      if (layout === 'sheet' && tiles.length) layoutGrid() // room under the last row
    }
  })
  tbRo.observe(toolbar)
  const ro = new ResizeObserver(() => {
    const w = root.clientWidth
    const h = root.clientHeight
    // Hidden (display:none: the tab you are not on) is a size of 0 x 0, not a resize: laying the tiles out in a box with no size squeezed
    // them all against the top, and nothing spread them out again when it came back. Keep the layout; the next real size re-fits it.
    if (!w || !h) return
    W = w
    H = h
    const reopen = open?.item.id
    if (open) collapse(false)
    const before = k
    applyScale()
    if (k !== before) {
      // Resized (or moved to another display): keep tile sizes and drift speed in proportion.
      for (const t of tiles) {
        t.size *= k / before
        t.vx *= k / before
        t.vy *= k / before
        if (!grid) dims(t)
      }
    }
    if (grid && !editor) layoutGrid()
    editor?.resize()
    for (const t of tiles) {
      const src = thumbSrc(t)
      if (grid) t.img.dataset.src = src
      // Only upgrade images that have already started loading; the rest pick up the new size when queued.
      if (t.img.getAttribute('src') && t.img.src !== src && !t.el.classList.contains('is-open')) t.img.src = src
    }
    if (reopen) void expand(reopen)
  })

  toolbar.addEventListener('pointerdown', () => dismissCoach(), true) // using the bar is the answer to the hint (the bottom bar sits where the hint does)
  menuBtn.addEventListener('click', () => setMenu(!menuOpen))
  scrim.addEventListener('click', () => setMenu(false))
  shareViewBtn.addEventListener('click', () => {
    void shareAlbum()
    setMenu(false)
  })
  tbView.addEventListener('click', () => setLayout(layout === 'cloud' ? 'sheet' : 'cloud'))
  tbPicks.addEventListener('click', () => setMode(mode === 'all' ? 'picks' : 'all'))
  tbMusic.addEventListener('click', () => musicBtn.click())
  backBtn.addEventListener('click', () => setMode('all'))
  musicBtn.addEventListener('click', () => {
    player?.toggle() // synchronous, inside the tap: browsers only start sound from a user gesture
    setMenu(false)
  })
  musicNext.addEventListener('click', () => player?.next())
  ebReset.addEventListener('click', resetClicked)
  menuReset.addEventListener('click', resetClicked)
  ebDone.addEventListener('click', () => editor?.clearActive())
  ebDelete.addEventListener('click', () => editor?.deleteActive())
  ebRestore.addEventListener('click', () => editor?.restoreActive())
  ebBigger.addEventListener('click', () => editor?.scaleActive(1.2))
  ebSmaller.addEventListener('click', () => editor?.scaleActive(1 / 1.2))
  ebOpen.addEventListener('click', () => {
    const id = editor?.activeIds()[0]
    if (id) void expand(id)
  })
  ebPick.addEventListener('click', () => {
    const ids = editor?.activeIds() ?? []
    const allPicked = ids.length > 0 && ids.every((id) => selected.has(id))
    for (const id of ids) if (allPicked) selected.delete(id); else selected.add(id)
    changed()
  })
  cloudBtn.addEventListener('click', () => {
    setLayout('cloud')
    setMenu(false)
  })
  sheetBtn.addEventListener('click', () => {
    setLayout('sheet')
    setMenu(false)
  })
  closeBtn.addEventListener('click', () => collapse())
  shareBtn.addEventListener('click', () => void shareFiles())
  shareTop.addEventListener('click', () => void shareFiles())
  pickBtn.addEventListener('click', () => open && toggle(open.item.id))
  viewBtn.addEventListener('click', () => {
    setMode(mode === 'all' ? 'picks' : 'all')
    setMenu(false)
  })
  saveBtn.addEventListener('click', () => {
    for (const id of sharedIds) selected.add(id)
    changed()
    saySel(`Saved ${sharedIds.length} to your picks`)
  })
  shareSelBtn.addEventListener('click', () => void shareSelection())
  zipBtn.addEventListener('click', () => void downloadZip())
  clearBtn.addEventListener('click', () => {
    selected.clear()
    changed()
    if (mode === 'picks') setMode('all')
  })
  field.addEventListener('click', (e) => {
    if (open && e.target === field) {
      if (immersive) setImmersive(false) // with the controls gone, the black around the photo brings them back, not closes
      else collapse()
    }
  })

  // ---- touch explore: drag to pan the cloud, a handle to open the sheet, pull down to come back, and a one-time hint
  let pan: { id: number; x: number; y: number; moved: boolean; samples: { t: number; x: number; y: number }[] } | null = null
  /** Until this time (ms, performance.now) clicks are swallowed: the click that ends a drag, or lands where a handle just vanished. */
  let clickGuardUntil = 0
  // Swipe left / right on an open photo for the next / previous one.
  let swipe: { id: number; x: number; y: number } | null = null
  field.addEventListener('pointerdown', (e) => {
    if (open && e.isPrimary && e.pointerType !== 'mouse' && !(e.target as Element).closest('video, iframe, button, a')) swipe = { id: e.pointerId, x: e.clientX, y: e.clientY }
  })
  field.addEventListener('pointerup', (e) => {
    const sw = swipe
    swipe = null
    if (!sw || sw.id !== e.pointerId || !open) return
    const dx = e.clientX - sw.x
    const dy = e.clientY - sw.y
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      clickGuardUntil = performance.now() + 120 // the swipe's own click must not close the photo
      step(dx < 0 ? 1 : -1)
    }
  })
  field.addEventListener('pointercancel', () => (swipe = null))
  field.addEventListener('pointerdown', (e) => {
    if (grid || open || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, samples: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }] }
    flingX = flingY = 0 // a touch stops a glide
    dismissCoach()
  })
  field.addEventListener('pointermove', (e) => {
    if (!pan || e.pointerId !== pan.id) return
    if (!pan.moved) {
      if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) < 8) return // still a tap
      pan.moved = true
      field.setPointerCapture(e.pointerId)
      root.classList.add('vadli--panning')
    }
    panBy(e.clientX - pan.x, e.clientY - pan.y)
    pan.x = e.clientX
    pan.y = e.clientY
    pan.samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY })
    if (pan.samples.length > 6) pan.samples.shift()
  })
  const endPan = (e: PointerEvent) => {
    if (!pan || e.pointerId !== pan.id) return
    const p = pan
    pan = null
    root.classList.remove('vadli--panning')
    if (!p.moved) return
    clickGuardUntil = performance.now() + 80
    // A flick glides on, at the speed the finger had over the last moments (nothing if motion is reduced, or the finger had stopped).
    const a = p.samples[0]
    const b = p.samples[p.samples.length - 1]
    const dt = (b.t - a.t) / 1000
    if (!reduced && dt > 0 && e.timeStamp - b.t < 90 && e.type === 'pointerup') {
      const cap = (v: number) => Math.max(-2400, Math.min(2400, v))
      flingX = cap((b.x - a.x) / dt)
      flingY = cap((b.y - a.y) / dt)
    }
  }
  field.addEventListener('pointerup', endPan)
  field.addEventListener('pointercancel', endPan)
  // the click that follows a drag must not open the tile the finger happened to start on (nor one under a vanished handle)
  root.addEventListener(
    'click',
    (e) => {
      if (performance.now() < clickGuardUntil) {
        e.stopPropagation()
        e.preventDefault()
      }
    },
    true,
  )

  // The hint: shown once per browser (the key remembers it), gone at the first touch or after a few seconds.
  let coachTimer = 0
  function showCoach(text: string, key: string, ms = 7000, where: 'bottom' | 'top' = 'bottom') {
    if (!explore || destroyed) return
    try {
      if (localStorage.getItem(key)) return
    } catch {
      /* storage blocked: the hint just shows each visit */
    }
    coach.textContent = text
    coach.dataset.key = key
    coach.classList.toggle('vadli-coach--top', where === 'top') // the pull-down hint belongs where the pulling happens
    coach.classList.toggle('vadli-coach--open', open !== null) // one of the hints for an open photo
    coach.hidden = false
    clearTimeout(coachTimer)
    coachTimer = window.setTimeout(dismissCoach, ms)
  }
  function dismissCoach() {
    if (coach.hidden) return
    coach.hidden = true
    clearTimeout(coachTimer)
    try {
      localStorage.setItem(coach.dataset.key ?? 'vadli:coach', '1')
    } catch {
      /* ignore */
    }
  }

  function openSheetFromHandle() {
    if (layout === 'sheet') return
    clickGuardUntil = performance.now() + 450 // the finger's own click must not land on a photo that appears under the handle
    dismissCoach()
    root.classList.add('vadli--rise') // the sheet slides up
    window.setTimeout(() => root.classList.remove('vadli--rise'), 450)
    setLayout('sheet')
    window.setTimeout(() => showCoach(touchUi ? 'Pull down at the top to come back to the cloud' : 'Scroll up at the top to come back to the cloud', 'vadli:coach-pull', 6000, 'top'), 600)
  }
  let hdrag: { id: number; y: number } | null = null
  handle.addEventListener('pointerdown', (e) => {
    hdrag = { id: e.pointerId, y: e.clientY }
    handle.setPointerCapture(e.pointerId)
    dismissCoach()
  })
  handle.addEventListener('pointermove', (e) => {
    if (!hdrag || e.pointerId !== hdrag.id) return
    const dy = Math.min(0, e.clientY - hdrag.y)
    handle.style.transform = dy < -4 ? `translate(-50%, ${Math.max(dy, -120)}px)` : '' // it follows the finger up
  })
  const endHandle = (e: PointerEvent) => {
    if (!hdrag || e.pointerId !== hdrag.id) return
    const dy = e.clientY - hdrag.y
    hdrag = null
    handle.style.transform = ''
    if (e.type === 'pointerup' && dy < -36) openSheetFromHandle() // dragged up; a tap opens it through `click` below
  }
  handle.addEventListener('pointerup', endHandle)
  handle.addEventListener('pointercancel', endHandle)
  handle.addEventListener('click', () => openSheetFromHandle()) // a tap, or the keyboard (Enter / Space)

  // The arrow at the top of the contact sheet: tap it, or drag it down, to go back to the cloud.
  let udrag: { id: number; y: number } | null = null
  upArrow.addEventListener('pointerdown', (e) => {
    udrag = { id: e.pointerId, y: e.clientY }
    upArrow.setPointerCapture(e.pointerId)
    dismissCoach()
  })
  upArrow.addEventListener('pointermove', (e) => {
    if (!udrag || e.pointerId !== udrag.id) return
    const dy = Math.max(0, e.clientY - udrag.y)
    upArrow.style.transform = dy > 4 ? `translate(-50%, ${Math.min(dy, 120)}px)` : '' // it follows the finger down
  })
  const endUpArrow = (e: PointerEvent) => {
    if (!udrag || e.pointerId !== udrag.id) return
    const dy = e.clientY - udrag.y
    udrag = null
    upArrow.style.transform = ''
    if (e.type === 'pointerup' && dy > 36) backToCloud() // dragged down; a tap goes back through `click` below
  }
  upArrow.addEventListener('pointerup', endUpArrow)
  upArrow.addEventListener('pointercancel', endUpArrow)
  upArrow.addEventListener('click', () => backToCloud())
  function backToCloud() {
    if (layout !== 'sheet') return
    clickGuardUntil = performance.now() + 450 // the finger's own click must not land on the cloud tile that appears under the arrow
    dismissCoach()
    setLayout('cloud')
  }

  // The arrows stay in view, then step back: 15 seconds without a touch, a mouse move, a wheel, a key or a scroll and they fade to a faint hint
  // (the gestures still work, and they are back at full strength at the next touch). A control that vanished could never be found by the people who need it.
  function wakeArrows() {
    if (!explore || destroyed) return
    root.classList.remove('vadli--quiet')
    clearTimeout(quietTimer)
    quietTimer = window.setTimeout(() => root.classList.add('vadli--quiet'), QUIET_MS)
  }
  const nudgeArrows = () => {
    const now = performance.now()
    if (now - wokeAt < 400 && !root.classList.contains('vadli--quiet')) return // a mouse move fires dozens of times a second
    wokeAt = now
    wakeArrows()
  }
  for (const ev of ['pointerdown', 'pointermove', 'touchstart', 'wheel', 'keydown']) root.addEventListener(ev, nudgeArrows, { capture: true, passive: true })
  field.addEventListener('scroll', nudgeArrows, { passive: true })
  wakeArrows()

  // Mouse and keyboard: scrolling is how you go on. In the cloud nothing scrolls, so a wheel (or ↓ / Page Down / End / Space) opens the
  // contact sheet, and you carry on scrolling to the end of it (where the footer is); a fresh wheel-up at the very top goes back.
  let wheelAcc = 0
  let wheelAt = 0
  let gestureAtTop = false
  const canLeadOn = () => explore && !open && !menuOpen && mode === 'all' && !editor
  root.addEventListener(
    'wheel',
    (e) => {
      if (!canLeadOn() || e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return // (ctrl + wheel is a pinch-zoom)
      const now = performance.now()
      const fresh = now - wheelAt > 350 // a new gesture, not the tail of the last one's momentum
      wheelAt = now
      if (fresh) {
        wheelAcc = 0
        gestureAtTop = layout === 'sheet' && field.scrollTop <= 0
      }
      if (layout === 'cloud') {
        wheelAcc = e.deltaY > 0 ? wheelAcc + e.deltaY : 0
        if (wheelAcc >= 60) {
          wheelAcc = 0
          openSheetFromHandle()
        }
      } else if (gestureAtTop && field.scrollTop <= 0 && e.deltaY < 0) {
        // only a gesture that BEGAN at the top: the momentum of a scroll that merely arrived there must not carry straight on out of the sheet
        wheelAcc -= e.deltaY
        if (wheelAcc >= 160) {
          wheelAcc = 0
          gestureAtTop = false
          setLayout('cloud')
        }
      }
    },
    { passive: true },
  )

  // Pull down at the very top of the contact sheet to go back to the cloud.
  const PULL = 90
  let pull: { y: number; dy: number } | null = null
  const pullable = () => touchUi && layout === 'sheet' && mode === 'all' && !open && !editor
  field.addEventListener(
    'touchstart',
    (e) => {
      pull = pullable() && field.scrollTop <= 0 && e.touches.length === 1 ? { y: e.touches[0].clientY, dy: 0 } : null
    },
    { passive: true },
  )
  field.addEventListener(
    'touchmove',
    (e) => {
      if (!pull) return
      if (field.scrollTop > 0 || e.touches.length !== 1) {
        pull = null
        pullHint.hidden = true
        return
      }
      pull.dy = e.touches[0].clientY - pull.y
      pullHint.hidden = pull.dy < 24
      pullHint.classList.toggle('is-ready', pull.dy >= PULL)
    },
    { passive: true },
  )
  const endPull = () => {
    const ready = pull && pull.dy >= PULL && field.scrollTop <= 0 && pullable()
    pull = null
    pullHint.hidden = true
    pullHint.classList.remove('is-ready')
    if (ready) setLayout('cloud')
  }
  field.addEventListener('touchend', endPull)
  field.addEventListener('touchcancel', endPull)
  const seat: Seat = { visible: () => root.isConnected && root.getClientRects().length > 0 }
  seats.add(seat)
  const claimSeat = () => {
    activeSeat = seat
  }
  for (const ev of ['pointerdown', 'pointerenter', 'focusin', 'wheel']) root.addEventListener(ev, claimSeat, { capture: true, passive: true })
  /** Is this instance the one the keyboard is for? */
  const keysAreMine = () => {
    if (!seat.visible()) return false
    if (seats.size < 2) return true
    if (activeSeat && activeSeat !== seat && activeSeat.visible()) return false // another one was used last, and it is showing
    if (!activeSeat || !activeSeat.visible()) return [...seats].find((s) => s.visible()) === seat // nobody claimed it: the first one showing
    return true
  }
  addEventListener('keydown', onKey)
  addEventListener('popstate', onPop)
  ro.observe(root)
  if (opts.header || opts.title) setHeader({ ...opts.header, title: opts.header?.title ?? opts.title })
  if (opts.footer) setFooter(opts.footer)

  async function boot() {
    try {
      if (opts.items) items = [...opts.items]
      else if (opts.apiKey && (opts.folders?.length || Object.keys(opts.groups ?? {}).length)) {
        const key = opts.apiKey
        // each group's folders are loaded (side by side) and tagged with the group; the group order is the album's order; loose `folders` come last, untagged
        const parts = await Promise.all([
          ...Object.entries(opts.groups ?? {}).map(async ([g, fs]) => (await loadFolders(fs, { apiKey: key, recursive: opts.recursive })).map((i) => ({ ...i, group: g }))),
          ...(opts.folders?.length ? [loadFolders(opts.folders, { apiKey: key, recursive: opts.recursive })] : []),
        ])
        const seen = new Set<string>()
        items = parts.flat().filter((i) => !seen.has(i.id) && !!seen.add(i.id))
      } else if (opts.feed) items = await fetchFeed(opts.feed)
      else throw new Error('Vadli needs `items`, `feed`, or `apiKey` + `folders` (or `groups`)')
      if (destroyed) return
      if (bgId) items = items.filter((i) => i.id !== bgId)
      if (!items.length) throw new Error('No photos or videos found in those folders')
      items.forEach((i) => byId.set(i.id, i))
      loadPicks()
      // A link carrying a selection (`#s=`): show just that subset, apart from the visitor's own picks.
      const wanted = parseShare(location).selection ?? []
      if (wanted.length) {
        const missing = wanted.filter((id) => !byId.has(id))
        if (missing.length && opts.apiKey) {
          await Promise.all(
            missing.map((id) =>
              getFile(id, { apiKey: opts.apiKey! })
                .then((f) => f && byId.set(f.id, f))
                .catch(() => undefined),
            ),
          )
        }
        sharedIds = wanted.filter((id) => byId.has(id))
        if (sharedIds.length) mode = 'shared'
      }
      if (destroyed) return
      const asked = parseShare(location).view
      if (opts.syncUrl && asked === 'sheet') layout = 'sheet'
      applyHeader() // a shared link opens in the "Shared selection" view
      setupGrid()
      view = computeView()
      queue = grid ? [...view].reverse() : shuffle([...view])
      status.hidden = true
      populate()
      syncSelBar()
      booted = true
      opts.onReady?.(items)
      raf = requestAnimationFrame((n) => ((last = n), frame(n)))
      if (layout === 'cloud') window.setTimeout(() => layout === 'cloud' && !open && showCoach(touchUi ? `Drag to explore · swipe up for all ${nounFor(scope().length)}` : `Scroll down for all the ${nounFor(scope().length)}`, 'vadli:coach'), 1200)
      if (opts.syncUrl && parseShare(location).file) applyHash()
    } catch (e) {
      fail(e)
    }
  }
  /** Show one group of the album (or all of it): the tiles are rebuilt from what is in that group. */
  function setGroup(g: string | null) {
    if (g === group) return
    group = g
    if (open) collapse() // (its address goes too)
    if (!booted) return // (boot builds the view from whatever group is set by then)
    syncCount()
    applyHeader()
    rebuild()
  }

  /** The soundtrack, replaced: what is playing stops, the new list loads. The same source again does nothing. */
  let soundtrackNow = JSON.stringify([opts.soundtrack ?? null, opts.soundtrackLink ?? null])
  async function swapSoundtrack(src?: string | SoundtrackTrack[], link?: string) {
    const id = JSON.stringify([src ?? null, link ?? null])
    if (id === soundtrackNow || destroyed) return
    soundtrackNow = id
    player?.destroy()
    player = null
    musicRow.hidden = true
    onPlayerChange({ playing: false, track: null, failed: false })
    opts.soundtrack = src
    opts.soundtrackLink = link
    applyMusicLink()
    syncToolbar()
    await loadSoundtrack()
  }

  void boot()
  void loadSoundtrack()

  return {
    expand,
    collapse: () => collapse(),
    shareUrl,
    selection: () => [...selected],
    select(id) {
      if (opts.selectable && byId.has(id) && !selected.has(id)) toggle(id)
    },
    deselect(id) {
      if (selected.has(id)) toggle(id)
    },
    clearSelection() {
      selected.clear()
      changed()
      if (mode === 'picks') setMode('all')
    },
    showSelection(on) {
      setMode(on ? 'picks' : 'all')
    },
    setView: (v) => setLayout(v),
    setTitle,
    shareViewUrl: (v) => albumUrl(v ?? layout),
    setHeader,
    setGroup,
    get group() {
      return group
    },
    setSoundtrack: swapSoundtrack,
    setFooter,
    get view() {
      return layout
    },
    get items() {
      return items
    },
    get sheet() {
      return editor
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(raf)
      clearTimeout(noteTimer)
      ro.disconnect()
      headRo.disconnect()
      tbRo.disconnect()
      removeEventListener('keydown', onKey)
      seats.delete(seat)
      if (activeSeat === seat) activeSeat = null
      for (const ev of ['pointerdown', 'pointerenter', 'focusin', 'wheel']) root.removeEventListener(ev, claimSeat, { capture: true } as EventListenerOptions)
      removeEventListener('popstate', onPop)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => {})
      // leave the element as we found it, so it can be reused (a framework re-mounting a component does exactly that)
      for (const c of [...root.classList]) if (c === 'vadli' || c.startsWith('vadli--')) root.classList.remove(c)
      root.style.removeProperty('--vadli-head')
      root.style.removeProperty('--vadli-uparrow-x')
      root.style.removeProperty('--vadli-open-mid')
      root.style.removeProperty('--vadli-uparrow-y')
      root.style.removeProperty('--vadli-tb-w')
      root.style.removeProperty('--vadli-tabs-h')
      bg.remove()
      field.remove()
      bar.remove()
      player?.destroy() // stops the music
      stopEditor()
      editBar.remove()
      sheetHost.remove()
      menu.remove()
      menuBtn.remove()
      toolbar.remove() // the header icons
      shareTop.remove()
      shareNote.remove()
      clearTimeout(shareNoteTimer)
      shareCache.clear()
      scrim.remove()
      corner.remove()
      io?.disconnect()
      clearTimeout(selTimer)
      status.remove()
      handle.remove()
      upArrow.remove()
      clearTimeout(quietTimer)
      coach.remove()
      pullHint.remove()
      prevBtn.remove()
      nextBtn.remove()
      clearTimeout(coachTimer)
    },
  }
}
