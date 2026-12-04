import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Sin proxy: el Smart Client habla directamente con cada nodo.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
