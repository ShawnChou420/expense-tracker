import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import react from '@vitejs/plugin-react'
import { staticRoutes } from './scripts/staticRoutes.mjs'

export default defineConfig({
  appType: 'mpa',
  // react() 只處理 src/next 的 .tsx（開發時的 /next）；正式建置見 vite.next.config.js
  plugins: [vue(), react({ include: /src\/next\/.*\.tsx?$/ }), staticRoutes()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
})
