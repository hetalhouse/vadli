import type { VadliBrand } from './brand'
import type { SoundtrackTrack } from './player'
import type { SheetEditor } from './sheet'

export type VadliKind = 'image' | 'video'

/** One photo or video in the cloud. */
export interface VadliItem {
  id: string
  kind: VadliKind
  name: string
  /** Natural size; used for aspect ratio only. */
  width: number
  height: number
  /**
   * Which part of the album this belongs to (a day, say). With `groups` set on the options it is filled in from the folder the file came from;
   * `setGroup()` then shows just one group's items, and nothing else changes: picks, sharing and links stay across the whole album.
   */
  group?: string
  /** Small preview shown while drifting (also the video poster). */
  thumb: string
  /** Large rendition shown when expanded. */
  full: string
  /** Playable source for videos. */
  video?: string
  /** Fallback embed (Drive's own player) if `video` fails to load. */
  embed?: string
  /** Length of a video in seconds (Drive reports it); shown on the tile's play badge as "0:03". */
  duration?: number
  /** Where to open the original. */
  page?: string
  /** Full-resolution file (Drive API media URL). */
  original?: string
  /**
   * A same-origin (so CORS-readable) copy of the thumbnail, for the 3D view, where images become WebGL textures. Google Photos
   * album images can't be textures (no CORS headers); `scripts/fetch-album.mjs --thumbs` downloads these. Relative to the page.
   */
  texture?: string
  /** Direct download link for the expanded view's Download button. Default: Drive's download URL for `id`. */
  download?: string
  /** `false` when scripts can't fetch this item's images (no CORS headers): it displays fine but can't go in the picks .zip. */
  corsFetch?: false
}

/** How a video plays once it is opened. */
export interface VadliVideoOptions {
  /** Start playing as soon as a video is opened. Default true (the visitor just clicked it). */
  autoplay?: boolean
  /** `true` always loops, `false` never, `'short'` loops clips of 15 seconds or less (a photo-booth clip, a boomerang). Default `'short'`. */
  loop?: boolean | 'short'
  /** Start muted. Default false (autoplay with sound is allowed after the click that opened the video; if a browser refuses, the video just waits for the play button). */
  muted?: boolean
}

export interface VadliOptions {
  /** Drive API key (Drive API enabled, restricted by HTTP referrer). */
  apiKey?: string
  /** Drive folder IDs; each must be shared "Anyone with the link". */
  folders?: string[]
  /**
   * Drive folders in named groups (each needs `apiKey`; `recursive` applies): `{ friday: [...], saturday: [...] }`. Everything is ONE album (one
   * cloud, one set of picks, one share icon, links that open any item); each item carries its `group`, and `setGroup()` filters the album to one of them.
   * Can be used alongside `folders` (those items have no group).
   */
  groups?: Record<string, string[]>
  /** Start showing only this group (see `groups`). Default: all of it. */
  group?: string
  /** Skip Drive and use these items directly (tests, demos, other sources). */
  items?: VadliItem[]
  /**
   * Take the photos from a JSON file instead: a URL to Media-RSS-as-JSON (`rss.channel.item[]` with `media:content`) or a plain
   * list of `{ url, title, width, height }`. Relative picture URLs resolve against the JSON file's address. The file must be
   * same-origin or send CORS headers. (`items`, or `apiKey` + `folders`, win if given.) See `parseFeed` for the shapes.
   */
  feed?: string
  /** Also read subfolders (up to 5 levels deep). Default false. */
  recursive?: boolean
  /** Most tiles in the DOM at once; the rest cycle in as tiles leave. Default 48. */
  maxTiles?: number
  /** Drift speed multiplier; 0 freezes the cloud. Default 1. */
  speed?: number
  /**
   * Preview size multiplier. 'auto' (default) grows previews with the screen: 1 (the sizes below)
   * up to a ~1280×720 window, then in proportion to the window's size. A number fixes it.
   */
  scale?: 'auto' | number
  /** Ceiling for 'auto' scaling. Default 3. */
  maxScale?: number
  /** Long-edge size range of a tile in px at scale 1 (these are the minimums). Default 90–240. */
  minSize?: number
  maxSize?: number
  /**
   * Image behind the cloud: a Drive file id or any image URL. If it's a file in
   * your folders it is also removed from the cloud so it isn't shown twice.
   */
  background?: string
  /** 0–1 darkening laid over the background image so tiles stay readable. Default 0.55. */
  backgroundDim?: number
  /** Thumbnails loading at once, at most (it backs off below this when Google throttles). Default 6. */
  imageConcurrency?: number
  /** Extra tries for a thumbnail that fails to load. Default 3. */
  imageRetries?: number
  /** First retry delay in ms; doubles each try. Default 1500. */
  imageRetryDelay?: number
  /** Start in the drifting 'cloud' (default) or the still 'sheet' of every photo. */
  view?: 'cloud' | 'sheet'
  /**
   * Music for the site: a list of tracks (`{ title, artist, artwork?, preview }`, `preview` = an audio file), or the
   * URL of a JSON file holding that list. Adds "Play music" to the menu: one tap starts it (no player on screen), it
   * moves through the tracks by itself and shuffles. `scripts/build-soundtrack.mjs` makes the list from a public
   * Apple Music playlist (Apple's 30-second previews).
   */
  soundtrack?: string | SoundtrackTrack[]
  /** An Apple Music link (https://music.apple.com/…) shown in the menu as "Open the full playlist in Apple Music". */
  soundtrackLink?: string
  /** Word used in the menu for the music: "Play music". Default "music". */
  soundtrackLabel?: string
  /**
   * Open the picks view in the fabric.js editor (default true): the visitor's picks lined up in a grid that they can
   * move, resize, delete and Reset. The contact sheet (every photo) and shared selections stay the plain still grid,
   * whose tick circles scroll with the photos. Needs the optional `fabric` package (loaded only when the picks view
   * is first opened). `false`, or if fabric can't be loaded, gives the plain still grid there too. `'all'` also
   * opens the full contact sheet in the editor (not the default: a very long canvas is heavier on phones).
   */
  editor?: boolean | 'all'
  /** Most photos the sheet editor keeps loaded in memory at once; the farthest from the screen are released. Default 120. */
  sheetMaxLoaded?: number
  /** A heading for the page, like a photo-album title: large, top-left, with the photo count as a quiet line under it. Default none. Shorthand for `header.title`. */
  title?: string
  /** The heading and a line under it, e.g. a wedding's date and place. Default none. */
  header?: VadliHeader
  /** A closing note shown at the end of the contact sheet, and in the ☰ menu (so it is reachable from every view). Default none. */
  footer?: VadliFooter
  /**
   * An "add yours" link: a button in the ☰ menu (so on a phone, under More) and a link at the end of the contact sheet, that goes to `href` (a page of your own
   * where guests upload photos; Vadli itself only shows the way). Only http(s), mailto and relative links. Default none.
   */
  contribute?: { label?: string; href: string }
  /**
   * Help a first-time visitor find their way. A big white arrow at the bottom of the cloud, with "448 photos" under it, opens the
   * contact sheet when clicked or tapped (or dragged), and a matching arrow at the top of the sheet brings you back to the cloud. On a
   * touch screen the arrow points the way your finger goes (up to open the sheet, down to come back); with a mouse, the way you scroll
   * (down, then up). After 15 seconds without a touch, mouse move, wheel, key or scroll the arrows fade to a faint hint (they still work,
   * and are back at full strength at the next touch). A one-time hint says so too. On touch screens, dragging the drifting cloud pans it (and a flick keeps
   * gliding) and pulling down at the top of the sheet returns to the cloud. With a mouse and keyboard, scrolling down
   * (the wheel, ↓, Page Down, End, Space) in the cloud leads on into the sheet, so its end (the footer) can be reached by
   * scrolling, and a fresh scroll up at the top returns to the cloud. Default true. `false` turns all of it off.
   */
  handle?: boolean
  /**
   * On a touch screen, a tap on an expanded photo hides everything but the photo (the bar, the previous / next arrows) and lets it fill the whole box;
   * a tap on it, on the black around it, Esc or the browser's back gesture brings the controls back. Where the browser has a Fullscreen API for any element
   * (Android, iPad) it takes the whole screen too; an iPhone only allows that for a video, so there it is the photo on black inside the page (use
   * `onImmersive` to hide your own header meanwhile). A video keeps its own player controls, which have a full-screen button. A one-time hint tells a
   * first-time visitor. Default true; `false` turns it off.
   */
  immersive?: boolean
  /**
   * On touch screens, show the quick actions (Sheet / Cloud, Select, Picks, Music and More) as a labelled bar along the
   * bottom, where a thumb reaches, instead of as small icons at the top right. Default true; it does nothing on
   * mouse-and-keyboard screens. `false` keeps the icons at the top.
   */
  tabs?: boolean
  /**
   * The branding line, "Made with Vadli · hetalhouse.github.io ↗", at the very end of the contact sheet and at the bottom of the
   * ☰ menu (so it can be reached from every view). Default on. `{ label, href }` changes the words and the link (http / https
   * only); `false` removes it.
   */
  brand?: boolean | VadliBrand
  /**
   * What this instance's saved picks and contact-sheet layouts are filed under (in the visitor's browser). Default: derived from the
   * `folders`, the `feed`, or the `items` themselves, so each album on a page has its own. Set it to share them between instances, or to
   * keep them when the list of items changes.
   */
  storageKey?: string
  /**
   * Show the file's name in the bar over an expanded photo or video. Default true. A name like `IMG_4821.jpg` says nothing to a visitor, so
   * turn it off for an album whose files are not named for people to read; the name stays as the picture's alt text for screen readers.
   */
  showName?: boolean
  /** How videos play when opened (see {@link VadliVideoOptions}). */
  video?: VadliVideoOptions
  /** Show the total number of photos/videos in the corner ("449 photos"; "8 of 449" in a picks view). Default true. */
  showCount?: boolean
  /** Let visitors tick photos and view/share/download just their picks. Default true. */
  selectable?: boolean
  /** Zip downloads use full-resolution originals instead of the 1600px rendition. Default false. */
  zipOriginals?: boolean
  /**
   * Build the link "Share this view" copies for the album's cloud or contact sheet. Default: the page's own address with the view
   * in the `#`, which works but shows no preview; give it a link to a share page (see `buildViewSharePage` and `renderAlbumSharePage`)
   * so the link unfurls with a picture.
   */
  shareViewLink?: (view: 'cloud' | 'sheet') => string
  /**
   * Build the link the Share button copies for a photo. Default: `<page>#m=<id>`, which opens the photo
   * but can't show a preview image when pasted into a chat. Supply a URL of a generated share page
   * (see `buildSharePage` and `scripts/build-share-pages.mjs`) to get one.
   */
  shareLink?: (item: VadliItem) => string
  /** Base URL for share links. Default: current origin + path. */
  shareBase?: string
  /** Read/write `#m=<id>` so the browser URL deep-links to the open item. Default true. With several instances on one page set it to false on all but one (they would fight over the same hash). */
  syncUrl?: boolean
  onReady?: (items: VadliItem[]) => void
  onExpand?: (item: VadliItem) => void
  onCollapse?: () => void
  /** The photo went full screen (`true`) or the controls came back (`false`); see `immersive`. A page can hide its own header while it lasts. */
  onImmersive?: (on: boolean) => void
  /** Called with the current picks (file ids) whenever they change. */
  onSelectionChange?: (ids: string[]) => void
  onError?: (error: Error) => void
}

/** The page heading: an album-style title, with a line under it (a date and place, say). All optional. */
export interface VadliHeader {
  title?: string
  subtitle?: string
}

/** A closing note: some plain text (a blank line starts a new paragraph) and links. All optional. */
export interface VadliFooter {
  text?: string
  /** Only http(s) and mailto links are shown. */
  links?: { label: string; href: string }[]
}

export interface Vadli {
  /** Open an item by id (loads it from Drive if it isn't in the cloud). */
  expand(id: string): Promise<void>
  collapse(): void
  /** Share link that reopens this item directly. */
  shareUrl(id: string): string
  /** The link "Share this view" would copy, for the cloud or the contact sheet (default: the one showing). */
  shareViewUrl(view?: 'cloud' | 'sheet'): string
  /** Ids of the visitor's picks. */
  selection(): string[]
  select(id: string): void
  deselect(id: string): void
  clearSelection(): void
  /** Show only the picks (true) or everything (false). */
  showSelection(on: boolean): void
  /** Switch between the drifting cloud and the contact sheet (every photo, still). */
  setView(view: 'cloud' | 'sheet'): void
  readonly view: 'cloud' | 'sheet'
  /** Set (or, with an empty string, remove) the page title. */
  setTitle(title: string): void
  /** Set the heading and its subtitle (`null` removes both). */
  setHeader(header: VadliHeader | null): void
  /** Set the closing note (`null` removes it). */
  setFooter(footer: VadliFooter | null): void
  /**
   * Show only one group of the album (`null`: all of it). Rebuilds the cloud / sheet; closes an open photo. Picks, sharing and links are not
   * affected: they work across the whole album.
   */
  setGroup(group: string | null): void
  readonly group: string | null
  /**
   * Replace the soundtrack: stops what is playing and loads the new list (a URL to a tracks JSON, or the tracks themselves; nothing removes the
   * music button). `link` is the playlist the menu links to. The same source again does nothing.
   */
  setSoundtrack(soundtrack?: string | SoundtrackTrack[], link?: string): Promise<void>
  readonly items: readonly VadliItem[]
  /** The sheet editor while the contact sheet / picks view is showing, else null (also handy for tests). */
  readonly sheet: SheetEditor | null
  destroy(): void
}
