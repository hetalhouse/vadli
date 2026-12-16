import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'Vadli',
      fileName: 'vadli',
    },
    // (Vite 5 writes the stylesheet as dist/style.css; package.json's "./style" export points there. scripts/check-package.mjs
    // fails the build if that ever stops being true, e.g. after a Vite upgrade.)
    emptyOutDir: true,
    // fabric is an optional peer dependency, loaded only when the contact sheet is first opened
    rollupOptions: { external: ['fabric'] },
  },
})
