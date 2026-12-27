import { defineConfig } from 'vite';

// Vite resolves the ES module graph (three, three/webgpu, three/tsl, addons) at
// build time, so the generated static site for Vercel needs no runtime import map.
export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  build: {
    target: 'esnext',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2600,
  },
});
