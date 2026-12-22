/** The line that brands the album at the end of the contact sheet and in the menu: "Made with Vadli", linking back home. */
export interface VadliBrand {
  /** The first line. Default "Made with Vadli". */
  label?: string
  /** Where it links (http or https only). Default https://hetalhouse.github.io/ */
  href?: string
}

export const DEFAULT_BRAND = { label: 'Made with Vadli', href: 'https://hetalhouse.github.io/' } as const

export interface ResolvedBrand {
  label: string
  href: string
  /** The address as people read it: "hetalhouse.github.io" (no scheme, no trailing slash). */
  host: string
}

/** `undefined` / `true` → the default; `false` → none; an object overrides the label and the link (an unsafe link falls back to the default). */
export function resolveBrand(b: boolean | VadliBrand | undefined): ResolvedBrand | null {
  if (b === false) return null
  const o = typeof b === 'object' && b ? b : {}
  const label = (o.label ?? '').trim() || DEFAULT_BRAND.label
  let url: URL
  try {
    url = new URL(o.href ?? DEFAULT_BRAND.href)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') url = new URL(DEFAULT_BRAND.href)
  } catch {
    url = new URL(DEFAULT_BRAND.href)
  }
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')
  return { label, href: url.href, host: url.host + path }
}
