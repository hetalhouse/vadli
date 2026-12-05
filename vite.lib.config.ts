import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'Vadli',
      fileName: 'vadli',
    },
    cssFileName: 'vadli',
    emptyOutDir: true,
    // fabric is an optional peer dependency, loaded only when the contact sheet is first opened
    rollupOptions: { external: ['fabric'] },
  },
})
