import { defineConfig } from 'vite'

// The demo app. `base` is relative so the build works on GitHub Pages under /vadli/.
export default defineConfig({
  root: 'demo',
  base: './',
  // esnext: the demo uses top-level await to look for album.json before it starts.
  build: { outDir: '../demo-dist', emptyOutDir: true, target: 'esnext' },
})
