import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5178,
    open: false,
    proxy: { '/api': 'http://127.0.0.1:8787' }
  },
  build: { outDir: 'dist', copyPublicDir: false, chunkSizeWarningLimit: 1500 }
})
