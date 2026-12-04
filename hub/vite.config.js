import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// Two pages: the shell at / and Reservations at /reservations/. Floor Plans is copied in after the build.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        shell: resolve(__dirname, 'index.html'),
        reservations: resolve(__dirname, 'reservations/index.html'),
      },
    },
  },
})
