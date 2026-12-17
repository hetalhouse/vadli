'use client'

import { createElement, forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref, type RefObject } from 'react'
import { createVadli, type Vadli as VadliControl, type VadliFooter, type VadliHeader, type VadliOptions } from '@hetalhouse/vadli'

/** The running control (what a `ref` gives you): `select`, `expand`, `setView`, ... */
export type VadliInstance = VadliControl
export type { VadliFooter, VadliHeader, VadliItem, VadliOptions } from '@hetalhouse/vadli'
// Plain helpers such as `sampleItems` are deliberately NOT re-exported: this file is a client module ('use client'), so in the
// Next.js App Router everything it exports becomes client-only and a Server Component could not call them. Import them from '@hetalhouse/vadli'.

/** The options as props: `header` / `footer` may be `null` to take them away again. */
export type VadliHookOptions = Omit<VadliOptions, 'header' | 'footer'> & { header?: VadliHeader | null; footer?: VadliFooter | null }

/** Everything `createVadli` takes, as props, plus how the box it fills is styled. */
export type VadliProps = VadliHookOptions & {
  className?: string
  style?: CSSProperties
}

/** Options that are applied to the running control (no restart): the rest need it created again. */
const LIVE_KEYS = ['title', 'header', 'footer', 'view'] as const

/** Event callbacks: always wired, and each call goes to the latest props (so adding or removing one never restarts anything). */
const EVENT_KEYS = ['onReady', 'onExpand', 'onCollapse', 'onSelectionChange', 'onError'] as const

let nextArrayId = 1
const arrayIds = new WeakMap<object, number>()
/** A cheap identity for a (possibly large) array, so `items` is compared by reference, not by content. */
const idOf = (a: object) => {
  let id = arrayIds.get(a)
  if (!id) arrayIds.set(a, (id = nextArrayId++))
  return id
}

/**
 * What decides whether the control must be created again: every option except the live ones and the callbacks (which
 * are always called through to the latest props). Options are compared by value, `items` by reference.
 */
function structuralKey(opts: Record<string, unknown>): string {
  const rest: Record<string, unknown> = {}
  for (const k of Object.keys(opts).sort()) {
    const v = opts[k]
    if ((LIVE_KEYS as readonly string[]).includes(k) || (EVENT_KEYS as readonly string[]).includes(k) || v === undefined) continue
    rest[k] = typeof v === 'function' ? '[fn]' : k === 'items' && Array.isArray(v) ? `items#${idOf(v)}` : v
  }
  return JSON.stringify(rest)
}

/**
 * Create a Vadli in the element `ref` points at, and keep it in step with the options.
 *
 * - Event callbacks (`onExpand`, `onSelectionChange`, ...) can change, appear or disappear without restarting anything.
 * - `title`, `header`, `footer` and `view` change the running control.
 * - Any other option change creates it again (so keep `items` / `folders` stable, e.g. with `useMemo`).
 * - It is destroyed on unmount, and safe under React StrictMode's mount, unmount, mount (the throwaway first mount builds nothing).
 *
 * Returns the element ref to attach, and the running control (null until it exists, and on the server).
 */
export function useVadli(options: VadliHookOptions = {}): { ref: RefObject<HTMLDivElement | null>; vadli: VadliControl | null } {
  const ref = useRef<HTMLDivElement | null>(null)
  const [vadli, setVadli] = useState<VadliControl | null>(null)
  const latest = useRef(options)
  latest.current = options
  const key = structuralKey(options as Record<string, unknown>)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let instance: VadliControl | null = null
    let cancelled = false
    let alive = true // a control that has been destroyed must not report anything
    // Created a microtask later: React's StrictMode runs this effect, cleans it up and runs it again straight away, and
    // that first run should never get as far as building a control (and loading photos, and announcing it is ready).
    queueMicrotask(() => {
      if (cancelled) return
      // Functions are handed over once, as trampolines to whatever the latest props say.
      const first = latest.current as Record<string, unknown>
      const trampoline = (k: string) => (...args: unknown[]) => {
        const f = (latest.current as Record<string, unknown>)[k]
        return alive && typeof f === 'function' ? f(...args) : undefined
      }
      const opts: Record<string, unknown> = {}
      for (const k of Object.keys(first)) {
        const v = first[k]
        if (v !== undefined && v !== null) opts[k] = typeof v === 'function' ? trampoline(k) : v
      }
      for (const k of EVENT_KEYS) opts[k] = trampoline(k)
      instance = createVadli(el, opts as VadliOptions)
      setVadli(instance)
    })
    return () => {
      cancelled = true
      alive = false
      if (instance) {
        instance.destroy()
        setVadli(null)
      }
    }
  }, [key])

  // The live options: applied to the running control whenever they change.
  const { header, title, footer, view } = options
  const headerKey = JSON.stringify(header ?? null) + '|' + (title ?? '')
  const footerKey = JSON.stringify(footer ?? null)
  useEffect(() => {
    if (vadli) vadli.setHeader(header || title ? { ...header, title: header?.title ?? title } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vadli, headerKey])
  useEffect(() => {
    if (vadli) vadli.setFooter(footer ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vadli, footerKey])
  useEffect(() => {
    if (vadli && view && vadli.view !== view) vadli.setView(view)
  }, [vadli, view])

  return { ref, vadli }
}

/**
 * The Vadli control as a component. It fills its box, so give it a size:
 *
 * ```tsx
 * <Vadli items={items} header={{ title: 'My album' }} style={{ height: 480 }} />
 * ```
 *
 * A `ref` gives you the running control (`ref.current?.select(id)`, `.expand(id)`, ...). Import the stylesheet once:
 * `import '@hetalhouse/vadli/style'`.
 */
export const Vadli = forwardRef<VadliControl | null, VadliProps>(function VadliComponent({ className, style, ...options }, forwardedRef: Ref<VadliControl | null>) {
  const { ref, vadli } = useVadli(options)
  useImperativeHandle(forwardedRef, () => vadli as VadliControl, [vadli])
  return createElement('div', { ref, className, style: { width: '100%', height: '100%', minHeight: 240, ...style } })
})
