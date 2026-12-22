# @hetalhouse/vadli-angular

Angular component for [Vadli](https://www.npmjs.com/package/@hetalhouse/vadli): a Google Drive / Photos album as a drifting, clickable, shareable cloud.
Standalone component, signal inputs; needs Angular 19 or later.

```bash
npm install @hetalhouse/vadli @hetalhouse/vadli-angular
# optional, for the picks editor: npm install fabric@^7
```

Add the stylesheet once, in your global `styles.css`:

```css
@import '@hetalhouse/vadli/style';
```

```ts
import { Component } from '@angular/core'
import { VadliComponent, sampleItems, type VadliItem } from '@hetalhouse/vadli-angular'

@Component({
  selector: 'app-album',
  imports: [VadliComponent],
  template: `
    <vadli
      style="height: 480px"
      [options]="options"
      [header]="{ title: 'My album', subtitle: 'Saturday, September 19 · Asheville' }"
      (expand)="opened($event)"
    />
  `,
})
export class AlbumComponent {
  readonly options = { items: sampleItems(40) } // or: apiKey + folders
  opened(item: VadliItem) { console.log('opened', item.name) }
}
```

- Inputs: `options` (everything `createVadli` takes), and the live ones `header`, `title`, `footer`, `view` (`'cloud' | 'sheet'`) which change the running control without a restart. Any other `options` change creates it again, so keep `items` / `folders` stable (a field, not a new literal in the template).
- Outputs: `ready`, `expand`, `collapse`, `selectionChange`, `loadError`.
- A `viewChild(VadliComponent)` gives `vadli()`: the running control (`select(id)`, `expand(id)`, ...), or `null` until it exists (and on the server).
- The control animates every frame, so it is created outside Angular's zone; the outputs come back inside it, so change detection runs when you need it.
- Server-side rendering: it renders an empty box and starts in the browser.

## Build

From the repo root, after `npm install` and `npm run build` (the core):

```bash
npm run build -w @hetalhouse/vadli-angular   # -> packages/vadli-angular/dist (publish that folder: npm publish ./dist)
```
