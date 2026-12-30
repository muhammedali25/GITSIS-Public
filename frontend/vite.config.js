import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import { cwd, env } from 'node:process'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

// Surum bilgisi "Hesabim" sayfasinda gosterilir (package.json tek kaynak).
// Importing the manifest lets the dev server reload its defines after a version change.
import pkg from './package.json'

// For local development point at the HTTPS GİTSİS gateway, never an external
// CDN. The gateway owns prefix routing, allowed paths and DS authorization.
const officeGateway = env.VITE_EURO_OFFICE_GATEWAY
const prepareOfficeRequest = (req) => {
  req.removeHeader('cookie')
  req.removeHeader('proxy-authorization')
  // Keep the signed editor file links on the same origin as the local iframe.
  // Never take the forwarded host or scheme from an incoming request.
  if (env.VITE_OFFICE_LOCAL_PREVIEW === '1') {
    req.setHeader('host', 'localhost:5173')
    req.setHeader('x-forwarded-proto', 'http')
  }
}

// Tema betiği uygulamadan önce ve engelleyerek çalışmalı. İçerik güvenliği kuralı satır içi betiğe
// izin vermez; bu yüzden içeriğine göre adlandırılmış ayrı dosya olarak sayfanın başına yazılır.
const themeBoot = () => {
  const name = 'theme-boot.js'
  const source = readFileSync(new URL(`./src/${name}`, import.meta.url), 'utf8')
  return {
    name: 'theme-boot',
    configureServer(server) {
      server.middlewares.use(`/${name}`, (_, res) => {
        res.setHeader('Content-Type', 'text/javascript')
        res.end(source)
      })
    },
    renderStart() {
      this.emitFile({ type: 'asset', name, source })
    },
    transformIndexHtml: {
      order: 'post',
      handler(_, { bundle }) {
        const file = Object.keys(bundle || {}).find((key) => /\/theme-boot-[\w-]+\.js$/.test(key))
        return [{ tag: 'script', attrs: { src: `/${file || name}` }, injectTo: 'head-prepend' }]
      },
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    themeBoot(),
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
      ...(officeGateway && {
        '/euro-office/': {
          target: officeGateway,
          changeOrigin: true,
          ws: true,
          secure: true,
          configure(proxy) {
            proxy.on('proxyReq', prepareOfficeRequest)
            proxy.on('proxyReqWs', prepareOfficeRequest)
          },
        },
      }),
      '/api': {
        target: env.VITE_PROXY_TARGET || 'http://localhost:4001',
        changeOrigin: true,
      },
    },
  },
  test: {
    // The Word frame receives this stylesheet as text. Do not stub it out.
    css: { include: [/\/officeChrome\.css(?:\?|$)/] },
    environment: 'jsdom',
    include: ['src/**/__tests__/**/*.{test,spec}.{js,jsx}'],
    // CI kosuculari yerel makineden birkac kat yavas: 25 satirli tablo testleri
    // varsayilan 5 sn sinirini asabiliyor (test atlanmaz, yalniz sure tanınır).
    testTimeout: 15000,
  },
})
