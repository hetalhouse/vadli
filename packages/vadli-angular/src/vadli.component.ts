import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, effect, inject, input, output, signal, untracked } from '@angular/core'
import { createVadli, type Vadli, type VadliFooter, type VadliHeader, type VadliItem, type VadliOptions } from '@hetalhouse/vadli'

/** Options applied to the running control (no restart); the rest need it created again. */
const LIVE_KEYS = ['title', 'header', 'footer', 'view']
const EVENT_KEYS = ['onReady', 'onExpand', 'onCollapse', 'onSelectionChange', 'onError']

let nextArrayId = 1
const arrayIds = new WeakMap<object, number>()
const idOf = (a: object) => {
  let id = arrayIds.get(a)
  if (!id) arrayIds.set(a, (id = nextArrayId++))
  return id
}

/**
 * What decides whether the control must be created again: every option except the live ones and the event callbacks.
 * Options are compared by value, `items` by reference.
 */
function structuralKey(opts: VadliOptions): string {
  const o = opts as Record<string, unknown>
  const rest: Record<string, unknown> = {}
  for (const k of Object.keys(o).sort()) {
    const v = o[k]
    if (LIVE_KEYS.includes(k) || EVENT_KEYS.includes(k) || v === undefined) continue
    rest[k] = typeof v === 'function' ? '[fn]' : k === 'items' && Array.isArray(v) ? `items#${idOf(v)}` : v
  }
  return JSON.stringify(rest)
}

/**
 * The Vadli control as an Angular component. It fills its box, so give it a size:
 *
 * ```html
 * <vadli [options]="{ items: photos }" [header]="{ title: 'My album' }" style="height: 480px" (expand)="onOpen($event)" />
 * ```
 *
 * Add the stylesheet once (`@import '@hetalhouse/vadli/dist/vadli.css';` in your global styles, or list the file under
 * `styles` in angular.json). The control animates every frame, so it runs outside Angular's zone; the outputs come back in.
 */
@Component({
  selector: 'vadli',
  standalone: true,
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: block; position: relative; width: 100%; height: 100%; min-height: 240px; }'],
})
export class VadliComponent {
  /** Everything `createVadli` takes. Changing anything but the live inputs below creates the control again, so keep `items` / `folders` stable. */
  readonly options = input<VadliOptions>({})
  /** The heading and its subtitle (live: no restart). */
  readonly header = input<VadliHeader | null>(null)
  /** A heading with just a title (shorthand for `header.title`). */
  readonly title = input<string>('')
  /** The closing note (live). */
  readonly footer = input<VadliFooter | null>(null)
  /** Which view is showing: the drifting cloud or the contact sheet (live). */
  readonly view = input<'cloud' | 'sheet' | undefined>(undefined)

  /** The photos are known. */
  readonly ready = output<VadliItem[]>()
  /** A photo was opened big. */
  readonly expand = output<VadliItem>()
  /** The open photo was closed. */
  readonly collapse = output<void>()
  /** The visitor's picks changed (ids). */
  readonly selectionChange = output<string[]>()
  /** Something went wrong (a failed Drive request, fabric missing...). */
  readonly loadError = output<Error>()

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  private readonly zone = inject(NgZone)
  private readonly browser = signal(false)
  private readonly instance = signal<Vadli | null>(null)
  private key = ''
  private token = { alive: false } // the running control's: a destroyed one must not report anything

  /** The running control (null until it exists, and on the server): `vadli()?.select(id)`, `.expand(id)`, ... */
  readonly vadli = this.instance.asReadonly()

  constructor() {
    afterNextRender(() => this.browser.set(true)) // never on the server
    inject(DestroyRef).onDestroy(() => {
      this.token.alive = false
      this.instance()?.destroy()
      this.instance.set(null)
    })

    // Create the control, and create it again when a structural option changes.
    effect(() => {
      if (!this.browser()) return
      const options = this.options()
      const key = structuralKey(options)
      untracked(() => {
        if (key === this.key && this.instance()) return
        this.key = key
        this.token.alive = false
        this.instance()?.destroy()
        const token = (this.token = { alive: true })
        // Events come back into Angular's zone (so change detection runs); a callback also given in `options` is still called.
        const inside =
          <A extends unknown[]>(emit: (...a: A) => void, user?: (...a: A) => void) =>
          (...a: A) => {
            if (!token.alive) return
            user?.(...a)
            this.zone.run(() => emit(...a))
          }
        this.instance.set(
          this.zone.runOutsideAngular(() =>
            createVadli(this.host.nativeElement, {
              ...options,
              onReady: inside((items: VadliItem[]) => this.ready.emit(items), options.onReady),
              onExpand: inside((item: VadliItem) => this.expand.emit(item), options.onExpand),
              onCollapse: inside(() => this.collapse.emit(), options.onCollapse),
              onSelectionChange: inside((ids: string[]) => this.selectionChange.emit(ids), options.onSelectionChange),
              onError: inside((e: Error) => this.loadError.emit(e), options.onError),
            }),
          ),
        )
      })
    })

    // The live inputs: applied to the running control whenever they change.
    effect(() => {
      const v = this.instance()
      const header = this.header()
      const title = this.title()
      if (v) untracked(() => v.setHeader(header || title ? { ...header, title: header?.title ?? (title || undefined) } : null))
    })
    effect(() => {
      const v = this.instance()
      const footer = this.footer()
      if (v) untracked(() => v.setFooter(footer))
    })
    effect(() => {
      const v = this.instance()
      const view = this.view()
      if (v && view) untracked(() => v.view !== view && v.setView(view))
    })
  }
}
