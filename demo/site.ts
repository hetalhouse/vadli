import type { VadliFooter } from '../packages/vadli/src'

/**
 * The details of this album's occasion: the line under the title and the closing note. All optional; the demo shows
 * them only for the real album (not for the generated sample tiles). The date and place are lifted from the couple's
 * WithJoy site, https://withjoy.com/brady-and-hetal (its hotel block, RSVP and other pre-wedding text is deliberately
 * left out: this is the album *after* the day); the footer is just the two links, no sign-off line.
 */
export const site: { mark?: string; photosTitle?: string; subtitle?: string; footer?: VadliFooter; videos?: { folders: string[]; title: string; subtitle: string } } = {
  // The name lives in the bar above the two albums (`mark`); with that bar showing, the albums' headings say what each album IS, so the name
  // is not written twice. (VITE_TITLE, "Hetal & Brady's Wedding", still names the page in the browser tab and the link previews.)
  mark: 'Hetal & Brady',
  photosTitle: 'Wedding photos',
  // The photo-booth clips from the welcome party, in Drive: Pics / 2026 / wedding / Video / H.264 (the web copies: H.264 plays in
  // every browser; the HEVC originals one folder up stay as the archive). VITE_VIDEO_FOLDERS (or ?vf=) overrides it.
  videos: { folders: ['17bvjgxaK6GvfN022ecX71O2D_Kd2UBot'], title: 'Photo booth', subtitle: 'The welcome party \u00b7 Friday, September 18, 2026' },
  subtitle: 'Saturday, September 19, 2026 \u00b7 Asheville, North Carolina',
  footer: {
    links: [
      { label: 'Our wedding website', href: 'https://withjoy.com/brady-and-hetal' },
      { label: 'Photo album on Google Photos', href: 'https://photos.app.goo.gl/K2n7piUtZwePboKD6' },
    ],
  },
}
