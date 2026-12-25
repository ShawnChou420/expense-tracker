import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { scopedCss } from './scripts/scopedCss.mjs'
import { staticRoutes } from './scripts/staticRoutes.mjs'

export default defineConfig({
  appType: 'mpa',
  plugins: [scopedCss(), react(), staticRoutes()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
})
