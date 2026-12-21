import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// En desarrollo /api se reenvía al backend (mismo origen para la cookie de sesión).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/api': process.env.VITE_API_TARGET || 'http://localhost:4000' } },
});
