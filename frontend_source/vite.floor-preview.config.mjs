// DEV-ONLY: preview server for the dining-room onboarding step. Loopback only; the only proxy is the loopback
// floor-setup service (127.0.0.1:8806) so the preview can save, redraw, inpaint and detect locally.
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: { host: '127.0.0.1', port: Number(process.env.FLOOR_PREVIEW_PORT || 4181), strictPort: true, open: false, proxy: { '/api/floor-setup': { target: 'http://127.0.0.1:8806', changeOrigin: false } } },
});
