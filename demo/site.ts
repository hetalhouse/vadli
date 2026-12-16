import type { VadliFooter } from '../packages/vadli/src'

/**
 * The details of this album's occasion: the line under the title and the closing note. All optional; the demo shows
 * them only for the real album (not for the generated sample tiles). The date and place are lifted from the couple's
 * WithJoy site, https://withjoy.com/brady-and-hetal (its hotel block, RSVP and other pre-wedding text is deliberately
 * left out: this is the album *after* the day); the footer is just the two links, no sign-off line.
 */
export const site: { subtitle?: string; footer?: VadliFooter } = {
  subtitle: 'Saturday, September 19, 2026 \u00b7 Asheville, North Carolina',
  footer: {
    links: [
      { label: 'Our wedding website', href: 'https://withjoy.com/brady-and-hetal' },
      { label: 'Photo album on Google Photos', href: 'https://photos.app.goo.gl/K2n7piUtZwePboKD6' },
    ],
  },
}
