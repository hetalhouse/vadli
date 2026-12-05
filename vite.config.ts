import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// The demo app. `base` is relative so the build works on GitHub Pages under /vadli/.
export default defineConfig({
  root: 'demo',
  base: './',
  // esnext: the demo uses top-level await to look for album.json before it starts.
  build: {
    outDir: '../demo-dist',
    emptyOutDir: true,
    target: 'esnext',
    // two pages: the cloud demo, and the 3D contact sheet prototype (view3d.html)
    rollupOptions: { input: { main: fileURLToPath(new URL('./demo/index.html', import.meta.url)), view3d: fileURLToPath(new URL('./demo/view3d.html', import.meta.url)) } },
  },
})
