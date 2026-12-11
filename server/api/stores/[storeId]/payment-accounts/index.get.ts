import { and, eq } from 'drizzle-orm'
import { getRouterParam, setHeader } from 'h3'
import { requireStoreOwner } from '../../../../auth/guards'
import { getDb } from '../../../../db/client'
import { stores } from '../../../../db/schema'
import { getPaymentAccount } from '../../../../services/payments/accounts'
import { defineApiHandler } from '../../../../utils/api-handler'

export default defineApiHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const ctx = await requireStoreOwner(event, getRouterParam(event, 'storeId'))
  const db = getDb()
  const [store] = await db.select({ manual: stores.manualTransferEnabled }).from(stores)
    .where(and(eq(stores.orgId, ctx.orgId), eq(stores.id, ctx.storeId)))
  return { account: await getPaymentAccount(db, ctx), manualTransferEnabled: store?.manual ?? false }
})
