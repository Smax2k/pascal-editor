import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Servie par le CRM sous /maquette-3d/ ; la page /maquette/<jeton> charge cet index.
export default defineConfig({
  base: '/maquette-3d/',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 6000 },
})
