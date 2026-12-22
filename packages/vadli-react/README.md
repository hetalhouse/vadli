# @hetalhouse/vadli-react

React (and Next.js) component and hook for [Vadli](https://www.npmjs.com/package/@hetalhouse/vadli): a Google Drive / Photos album as a drifting, clickable,
shareable cloud.

```bash
npm install @hetalhouse/vadli @hetalhouse/vadli-react
# optional, for the picks editor: npm install fabric@^7
```

```tsx
import { sampleItems } from '@hetalhouse/vadli'
import { Vadli } from '@hetalhouse/vadli-react'
import '@hetalhouse/vadli/style' // once, anywhere

const items = sampleItems(40) // or: apiKey + folders

export function Album() {
  return (
    <Vadli
      items={items}
      header={{ title: 'My album', subtitle: 'Saturday, September 19 · Asheville' }}
      footer={{ links: [{ label: 'Our website', href: 'https://example.com' }] }}
      style={{ height: 480 }}
      onExpand={(item) => console.log('opened', item.name)}
    />
  )
}
```

`<Vadli>` takes every option `createVadli` does, as props, plus `className` and `style`. It fills its box, so give it a size.

- `ref` gives the running control: `const ref = useRef<VadliInstance>(null)` then `ref.current?.select(id)`, `.expand(id)`, `.setView('sheet')`.
- `useVadli(options)` is the same thing as a hook: `const { ref, vadli } = useVadli({...})` and put `ref` on your own element.
- `header`, `title`, `footer` and `view` change the running control. Event callbacks (`onReady`, `onExpand`, `onCollapse`, `onSelectionChange`, `onError`) always call the latest function and never restart anything. Any other option change creates the control again, so keep `items` (compared by reference) and `folders` stable, e.g. with `useMemo`.
- Safe under React StrictMode and on the server: the component renders an empty box, and the control starts in the browser.

## Next.js (App Router)

The package starts with `'use client'`, so you can import it into a Server Component page directly:

```tsx
// app/page.tsx (a Server Component)
import { Album } from './album' // or import { Vadli } from '@hetalhouse/vadli-react' inside your own 'use client' file
```

Import the stylesheet in `app/layout.tsx` (`import '@hetalhouse/vadli/style'`). Props that cross the server/client boundary
must be serializable, so pass `items` / `folders` / `header` (not functions) from a Server Component, and handlers from a client one.

Because the whole package is a client module, a Server Component can't *call* anything it exports. Plain helpers such as
`sampleItems()` therefore come from the core package (`import { sampleItems } from '@hetalhouse/vadli'`), which is not marked
`'use client'` and so runs on the server too.
