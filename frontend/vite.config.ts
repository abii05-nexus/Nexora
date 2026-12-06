import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './', // relative asset paths so the build works from any folder or hosted link
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/api': 'https://nexora-y5b0.onrender.com' } },
  preview: { port: 4173, proxy: { '/api': 'https://nexora-y5b0.onrender.com' } },
})
