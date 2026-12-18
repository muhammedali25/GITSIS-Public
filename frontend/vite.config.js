import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import { cwd } from 'node:process'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

// Surum bilgisi "Hesabim" sayfasinda gosterilir (package.json tek kaynak).
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'production-idle-default',
      apply: 'build',
      config(_, { mode }) {
        // Docker ve doğrudan Linux derlemesi aynı süreyle aynı çıktıyı üretmeli.
        const minutes = loadEnv(mode, cwd(), 'VITE_IDLE_MINUTES').VITE_IDLE_MINUTES || '60'
        return { define: { 'import.meta.env.VITE_IDLE_MINUTES': JSON.stringify(minutes) } }
      },
    },
  ],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    port: 5173,
    open: true,
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:4001', // eslint-disable-line no-undef
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/__tests__/**/*.{test,spec}.{js,jsx}'],
    // CI kosuculari yerel makineden birkac kat yavas: 25 satirli tablo testleri
    // varsayilan 5 sn sinirini asabiliyor (test atlanmaz, yalniz sure tanınır).
    testTimeout: 15000,
  },
})
