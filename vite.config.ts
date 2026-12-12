import { defineConfig } from 'vite';

// base './' keeps every asset URL relative so the build works under
// https://<username>.github.io/<repo>/ on GitHub Pages.
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
});
