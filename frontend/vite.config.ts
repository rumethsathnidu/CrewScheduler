import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5310,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:4310',
      '/socket.io': { target: 'http://127.0.0.1:4310', ws: true },
    },
  },
});
