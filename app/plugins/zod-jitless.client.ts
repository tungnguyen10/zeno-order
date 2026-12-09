import { z } from 'zod'

// The CSP forbids unsafe-eval. Zod otherwise probes `new Function`, which the browser
// reports as a securitypolicyviolation even though the throw is caught. This must run
// at module evaluation, before any schema is constructed.
z.config({ jitless: true })

export default defineNuxtPlugin({ name: 'zod-jitless', enforce: 'pre', setup() {} })
