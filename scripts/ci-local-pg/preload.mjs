// CI only, loaded with `node --import` (NODE_OPTIONS) when ZENO_CI_LOCAL_PG=1. Every copy of
// @neondatabase/serverless (project node_modules, .output, @nuxt/test-utils builds, Playwright workers) is pointed
// at bridge.mjs instead of Neon. Child processes inherit NODE_OPTIONS, so the app servers the suites start do too.
// Nothing changes when the variable is unset: the Neon jobs keep using the driver as shipped.
import { registerHooks } from 'node:module'

if (process.env.ZENO_CI_LOCAL_PG === '1') {
  const { hostname } = new URL(process.env.DATABASE_URL ?? 'postgres://invalid')
  // The bridge ignores the host, so a Neon URL here would silently run against the local database while
  // looking like Neon. Refuse anything that does not say it is local.
  if (!['127.0.0.1', 'localhost'].includes(hostname)) throw new Error('ZENO_CI_LOCAL_PG=1 requires a localhost DATABASE_URL')

  const { default: WebSocket } = await import('ws')
  const target = `127.0.0.1:${process.env.CI_PG_WS_PORT ?? 54330}/v2`
  globalThis.__zenoCiLocalPg = (config) => {
    config.wsProxy = () => target
    config.useSecureWebSocket = false
    config.forceDisablePgSSL = true
    config.pipelineConnect = false
    config.pipelineTLS = false
    config.webSocketConstructor = WebSocket
    // server/plugins/neon-proxy.ts would swap in a proxy-tunnelling constructor; keep the plain one.
    Object.defineProperty(config, 'webSocketConstructor', { get: () => WebSocket, set() {}, configurable: true })
  }

  const isDriverEntry = url => /\/@neondatabase\/serverless\/index\.mjs$/.test(url)
  registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context)
      if (isDriverEntry(result.url)) return { ...result, url: `${result.url}?zeno-ci-wrap`, shortCircuit: true }
      return result
    },
    load(url, context, next) {
      if (!url.endsWith('?zeno-ci-wrap')) return next(url, context)
      const real = JSON.stringify(url.replace(/\?zeno-ci-wrap$/, '?zeno-ci-real'))
      return {
        format: 'module',
        shortCircuit: true,
        source: `export * from ${real}\nimport { neonConfig } from ${real}\nglobalThis.__zenoCiLocalPg(neonConfig)\n`,
      }
    },
  })
}
