import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Lets the image models use several processor cores. vercel.json sends the same headers.
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  server: { headers },
  preview: { headers },
})
