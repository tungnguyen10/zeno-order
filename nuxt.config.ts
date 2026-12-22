export default defineNuxtConfig({
  $env: {
    e2e: { buildDir: '.cache/nuxt-e2e', devtools: { enabled: false } },
  },
  compatibilityDate: '2026-09-14',
  devtools: { enabled: true },
  modules: ['@nuxt/eslint', '@nuxt/ui', '@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  typescript: {
    strict: true,
    typeCheck: true,
  },
  fonts: {
    defaults: { subsets: ['vietnamese', 'latin'], styles: ['normal'] },
    families: [
      { name: 'Fraunces', provider: 'google', weights: [500, 600], preload: true },
      { name: 'Work Sans', provider: 'google', weights: [400, 500, 600] },
      { name: 'IBM Plex Mono', provider: 'google', weights: [400, 500] },
    ],
  },
  colorMode: { preference: 'system', fallback: 'light', storageKey: 'zeno-color-mode' },
  icon: { serverBundle: 'local', clientBundle: { scan: true } },
  app: {
    head: {
      htmlAttrs: { lang: 'vi' },
      titleTemplate: '%s — ZENO',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'description', content: 'Đặt món tại bàn qua QR cho quán cafe & trà sữa.' },
        { name: 'apple-mobile-web-app-title', content: 'ZENO' },
        // Standalone PWA on iOS/Android (also required for iOS Web Push once the app is installed).
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        { rel: 'manifest', href: '/site.webmanifest' },
      ],
    },
  },
  runtimeConfig: {
    public: {
      neonAuthUrl: process.env.NEON_AUTH_BASE_URL ?? '',
      appBaseUrl: process.env.APP_BASE_URL ?? 'http://localhost:3000',
      // Web Push VAPID public key; empty disables the push opt-in on the client.
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
      // Google Analytics 4 measurement ID (G-XXXXXXXXXX); empty disables tracking entirely.
      gaMeasurementId: process.env.NUXT_PUBLIC_GA_MEASUREMENT_ID ?? '',
    },
  },
  vite: {
    // The auth client is imported lazily; pre-bundle it so the dev server doesn't re-optimize and reload mid-navigation.
    optimizeDeps: { include: ['@neon/auth', 'zod', 'qrcode'] },
  },
  nitro: {
    compressPublicAssets: { gzip: true, brotli: true },
  },
  routeRules: {
    '/api/webhooks/**': { headers: { 'cache-control': 'no-store' } },
    '/app/**': { ssr: false },
    // Địa chỉ ngắn để gõ bằng remote trên trình duyệt TV.
    '/tv': { redirect: '/app/kitchen/tv' },
    // TV mở bằng link riêng: mã nằm trong đường dẫn, nên không gửi Referrer và không cho lập chỉ mục.
    '/tv/**': {
      ssr: false,
      headers: {
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-store',
      },
    },
    '/login': { ssr: false },
    '/signup': { ssr: false },
    '/onboarding': { ssr: false },
    '/invite/**': { ssr: false },
    '/o/**': {
      ssr: false,
      headers: {
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-store',
      },
    },
  },
})
