import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: '/',
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    host: '127.0.0.1',
    port: 4179,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4179,
    strictPort: true,
  },
  build: {
    outDir: 'kds-preview-static',
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'kds-mobile-preview.html'),
    },
  },
});
