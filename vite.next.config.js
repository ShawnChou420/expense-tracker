import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// React 版（/next）獨立建置，輸出到同一個 dist。
// 不和 Vue 版放在同一次建置：共用模組會被重新切塊，改變現有頁面的檔案。
export default defineConfig({
  appType: 'mpa',
  plugins: [react()],
  publicDir: false,
  define: {
    // 共用服務仍使用 Vue 的 ref 與 vue-i18n；只需要響應式核心，關掉用不到的功能
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    __VUE_I18N_FULL_INSTALL__: 'false',
    __VUE_I18N_LEGACY_API__: 'false',
    __INTLIFY_PROD_DEVTOOLS__: 'false',
  },
  build: {
    emptyOutDir: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./next/index.html', import.meta.url)),
      output: {
        entryFileNames: 'assets/next/[name]-[hash].js',
        chunkFileNames: 'assets/next/[name]-[hash].js',
        assetFileNames: 'assets/next/[name]-[hash][extname]',
      },
    },
  },
})
