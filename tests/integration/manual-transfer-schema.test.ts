import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { orders, storeMembers, stores } from '../../server/db/schema'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

it('defaults manual transfer off, staff permission off and no customer report', async () => {
  const t = await createTenant('mts')
  const staff = await addStaff(t.store)
  const order = await createOrderRow(t.store)
  const [store] = await getDb().select().from(stores).where(eq(stores.id, t.store.id))
  const [member] = await getDb().select().from(storeMembers).where(eq(storeMembers.userId, staff.userId))
  const [row] = await getDb().select().from(orders).where(eq(orders.id, order.id))
  expect(store!.manualTransferEnabled).toBe(false)
  expect(member!.canConfirmTransfers).toBe(false)
  expect(row!.transferReportedAt).toBeNull()
})
