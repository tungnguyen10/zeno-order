import { closeDb, getDb } from '../server/db/client'
import { seedSampleOrders } from '../server/services/ordering/seed-orders'
import { assertSeedEnvironment } from '../shared/seed-environment'
import { loadEnvFileOverride } from '../tests/support/test-env'

// Same guard as the catalog seed: ZENO_SEED_CATALOG=1, NEON_BRANCH=test|development, SEED_STORE_ID. Never production.
let failed = false

try {
  loadEnvFileOverride(process.env.ENV_FILE ?? '.env.test')
  const storeId = assertSeedEnvironment(process.env)
  const result = await seedSampleOrders(getDb(), storeId)
  console.info(result.created ? `Created ${result.orders} sample orders` : 'Dữ liệu mẫu đã có; no changes')
}
catch {
  failed = true
}
finally {
  try {
    await closeDb()
  }
  catch {
    failed = true
  }
}

if (failed) {
  console.error('Order seed failed; check explicit seed opt-in, branch, store ID and database configuration')
  process.exitCode = 1
}
