import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

// Versión visible en Perfil (como viñeta): si no llega VITE_APP_VERSION, git describe (ej. v1.2.1-3-gabc1234).
process.env.VITE_APP_VERSION ??= (() => {
  try { return execSync('git describe --tags --always --dirty', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return 'dev' }
})()

// = --background oscuro de src/tokens.css (el manifest no puede leer variables CSS).
const FONDO = '#0A0B0D'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate', // la versión nueva se instala sola la próxima vez que abres la app
      manifest: {
        name: 'Veya',
        short_name: 'Veya',
        description: 'Tu lista de películas, series, anime y libros',
        lang: 'es',
        start_url: '/',
        display: 'standalone',
        theme_color: FONDO,
        background_color: FONDO,
        icons: [
          { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icono-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        // Pósters y portadas: se guardan al verlos, así la lista se ve sin internet.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /(^|\.)(image\.tmdb\.org|covers\.openlibrary\.org|anilist\.co)$/.test(url.hostname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'imagenes',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  // En desarrollo, /api va al Worker local (`pnpm dev` en ../worker) o al que diga VEYA_API.
  server: { proxy: { '/api': { target: process.env.VEYA_API ?? 'http://localhost:8787', changeOrigin: true } } },
  test: { globals: true, environment: 'node' },
})
