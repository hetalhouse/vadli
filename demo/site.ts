import type { VadliFooter } from '../src'

/**
 * The details of this album's occasion: the line under the title and the closing note. All optional; the demo shows
 * them only for the real album (not for the generated sample tiles). Wording lifted from the couple's WithJoy site,
 * https://withjoy.com/brady-and-hetal : the date and place from its event details, the sign-off from its Registry page.
 * (Its hotel block, RSVP and other pre-wedding text is deliberately left out: this is the album *after* the day.)
 */
export const site: { subtitle?: string; footer?: VadliFooter } = {
  subtitle: 'Saturday, September 19, 2026 \u00b7 Asheville, North Carolina',
  footer: {
    text: 'Your presence is enough of a present to us!',
    links: [{ label: 'Our wedding website', href: 'https://withjoy.com/brady-and-hetal' }],
  },
}
