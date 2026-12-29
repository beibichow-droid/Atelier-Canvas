import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  publicDir: '../../public/tools/procedural-terrains',
  plugins: [react({ jsxRuntime: 'automatic' })],
  esbuild: { jsx: 'automatic' },
  worker: { format: 'es' },
  build: { outDir: 'dist', copyPublicDir: false, target: 'es2022', rollupOptions: { output: { manualChunks: { three: ['three'], react: ['react', 'react-dom'] } } } },
});
