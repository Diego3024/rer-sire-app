import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3100', changeOrigin: false } },
  },
  optimizeDeps: { include: ['@rer/compartido'] },
  build: { commonjsOptions: { include: [/compartido/, /node_modules/] } },
});
