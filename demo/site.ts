import type { VadliFooter } from '../packages/vadli/src'
import dayFolders from './folders.json' // (the deploy reads the same file, to build a share page for every photo and video here)

/**
 * The details of this album's occasion: the line under the title and the closing note. All optional; the demo shows
 * them only for the real album (not for the generated sample tiles). The date and place are lifted from the couple's
 * WithJoy site, https://withjoy.com/brady-and-hetal (its hotel block, RSVP and other pre-wedding text is deliberately
 * left out: this is the album *after* the day); the footer is just the two links, no sign-off line.
 */
/** One day of the wedding weekend: a tab of the page, an album of whatever was made that day (photos and videos together). */
export interface Day {
  /** The tab's label. */
  label: string
  /** The album's heading, and the line under it. */
  title: string
  subtitle: string
  /** Drive folders that are always part of this day's album (Saturday's photos come from VITE_DRIVE_FOLDERS; these come with them). */
  folders: string[]
}

export const site: { mark?: string; subtitle?: string; footer?: VadliFooter; days: { friday: Day; saturday: Day }; all: Day } = {
  // The weekend is organised by DAY, not by kind of file: each day is a tab with everything from that day, photos and videos together
  // (an album of a mix says "N items"; videos have a play badge and play where they are), and its own playlist. The name is the page's
  // heading, in the bar above (`mark`, in the albums' own heading style, only bigger); each album's heading says which day it is.
  mark: "Hetal & Brady's Wedding",
  days: {
    // The welcome party. Drive: Pics / 2026 / wedding / Video / H.264, the photo-booth clips' web copies (H.264 plays in every browser; the
    // iPhone-format HEVC originals one folder up stay as the archive). VITE_FRIDAY_FOLDERS (or ?ff=) overrides it.
    friday: { label: 'Friday', title: 'Welcome party', subtitle: 'Friday, September 18, 2026', folders: dayFolders.friday },
    // The wedding. The photos are VITE_DRIVE_FOLDERS; Pics / 2026 / wedding / Video / Ceremony is where the ceremony film goes (drop the file
    // in: it joins this album on the next page load).
    saturday: { label: 'Saturday', title: 'Wedding day', subtitle: 'Saturday, September 19, 2026 \u00b7 Asheville, North Carolina', folders: dayFolders.saturday },
  },
  // The "All" tab: the whole weekend in one cloud (and the way to send photos from both days at once)
  all: { label: 'All', title: 'The whole weekend', subtitle: 'September 18 and 19, 2026', folders: [] },
  subtitle: 'Saturday, September 19, 2026 \u00b7 Asheville, North Carolina',
  footer: {
    links: [
      { label: 'Our wedding website', href: 'https://withjoy.com/brady-and-hetal' },
      { label: 'Photo album on Google Photos', href: 'https://photos.app.goo.gl/K2n7piUtZwePboKD6' },
    ],
  },
}
