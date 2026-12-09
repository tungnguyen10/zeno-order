import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { isUniqueViolation } from '../../server/db/errors'
import { deliveryZones, deliveryZoneWards } from '../../server/db/schema'
import { resetDb } from '../support/db'
import { addZoneWards, createTenant, createZone } from '../support/fixtures'

const BEN_THANH = { code: '26743', name: 'Phường Bến Thành' }

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

describe('delivery_zone_wards', () => {
  it('rejects the same ward in two zones of one store', async () => {
    const t = await createTenant('wa')
    const first = await createZone(t.store, { name: 'A' })
    const second = await createZone(t.store, { name: 'B' })
    await addZoneWards(t.store, first.id, [BEN_THANH])
    const error = await addZoneWards(t.store, second.id, [BEN_THANH]).then(() => null, (e: unknown) => e)
    expect(isUniqueViolation(error, 'delivery_zone_wards_store_ward_uq')).toBe(true)
  })

  it('lets two different stores use the same ward', async () => {
    const a = await createTenant('wb1')
    const b = await createTenant('wb2')
    await addZoneWards(a.store, (await createZone(a.store)).id, [BEN_THANH])
    await addZoneWards(b.store, (await createZone(b.store)).id, [BEN_THANH])
    expect(await getDb().select().from(deliveryZoneWards)).toHaveLength(2)
  })

  it('removes a zone\'s wards when the zone is deleted', async () => {
    const t = await createTenant('wc')
    const zone = await createZone(t.store)
    await addZoneWards(t.store, zone.id, [BEN_THANH])
    await getDb().delete(deliveryZones).where(eq(deliveryZones.id, zone.id))
    expect(await getDb().select().from(deliveryZoneWards)).toEqual([])
  })
})
