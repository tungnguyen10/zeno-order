import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { createZone, listZones, updateZone } from '../../server/services/catalog/delivery-zones'
import { resetDb } from '../support/db'
import { addZoneWards, createTenant } from '../support/fixtures'

const BEN_THANH = '26743'
const SAI_GON = '26740'
const TAN_DINH = '26737'

const ctxOf = (t: { owner: { userId: string }, org: { id: string } }, store: { id: string }): StoreContext => ({
  userId: t.owner.userId, orgId: t.org.id, storeId: store.id, role: 'OWNER',
})

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

describe('zones with wards', () => {
  it('names the zone from its wards (sorted) when no name is given', async () => {
    const t = await createTenant('zn')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { feeVnd: 15000, wardCodes: [SAI_GON, BEN_THANH] })
    expect(zone.name).toBe('Phường Bến Thành, Phường Sài Gòn')
    expect(zone.wards).toEqual([{ code: BEN_THANH, name: 'Phường Bến Thành' }, { code: SAI_GON, name: 'Phường Sài Gòn' }])
  })

  it('keeps an explicit name and lists wards back', async () => {
    const t = await createTenant('zk')
    await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 15000, wardCodes: [BEN_THANH] })
    const [zone] = await listZones(getDb(), ctxOf(t, t.store))
    expect(zone).toMatchObject({ name: 'Trung tâm', wards: [{ code: BEN_THANH, name: 'Phường Bến Thành' }] })
  })

  it('still creates a legacy zone without wards', async () => {
    const t = await createTenant('zl')
    expect(await createZone(getDb(), ctxOf(t, t.store), { name: 'Cũ', feeVnd: 10000 })).toMatchObject({ name: 'Cũ', wards: [] })
  })

  it('rejects an unknown ward code and creates nothing', async () => {
    const t = await createTenant('zu')
    await expect(createZone(getDb(), ctxOf(t, t.store), { feeVnd: 1000, wardCodes: ['99999999'] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect(await listZones(getDb(), ctxOf(t, t.store))).toEqual([])
  })

  it('refuses a ward that already belongs to another zone, naming it, and rolls the zone back', async () => {
    const t = await createTenant('zt')
    await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 15000, wardCodes: [BEN_THANH] })
    const error = await createZone(getDb(), ctxOf(t, t.store), { name: 'Khác', feeVnd: 20000, wardCodes: [SAI_GON, BEN_THANH] }).then(() => null, (e: unknown) => e)
    expect(error).toMatchObject({ code: 'WARD_TAKEN' })
    expect((error as Error).message).toContain('Phường Bến Thành')
    expect((error as Error).message).toContain('Trung tâm')
    expect(await listZones(getDb(), ctxOf(t, t.store))).toHaveLength(1)
  })

  it('replaces the ward set on update and frees removed wards for other zones', async () => {
    const t = await createTenant('zr')
    const a = await createZone(getDb(), ctxOf(t, t.store), { name: 'A', feeVnd: 1000, wardCodes: [BEN_THANH, SAI_GON] })
    const b = await createZone(getDb(), ctxOf(t, t.store), { name: 'B', feeVnd: 2000, wardCodes: [TAN_DINH] })
    expect((await updateZone(getDb(), ctxOf(t, t.store), a.id, { wardCodes: [BEN_THANH] })).wards.map(w => w.code)).toEqual([BEN_THANH])
    expect((await updateZone(getDb(), ctxOf(t, t.store), b.id, { wardCodes: [TAN_DINH, SAI_GON] })).wards.map(w => w.code).sort()).toEqual([SAI_GON, TAN_DINH].sort())
  })

  it('does not touch wards when updating only the fee, and keeps the name when wards change', async () => {
    const t = await createTenant('zf')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 1000, wardCodes: [BEN_THANH] })
    expect((await updateZone(getDb(), ctxOf(t, t.store), zone.id, { feeVnd: 2000 })).wards).toHaveLength(1)
    expect(await updateZone(getDb(), ctxOf(t, t.store), zone.id, { wardCodes: [BEN_THANH, SAI_GON] })).toMatchObject({ name: 'Trung tâm' })
  })

  it('turns a zone back into a legacy zone with an empty wardCodes list', async () => {
    const t = await createTenant('ze')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 1000, wardCodes: [BEN_THANH] })
    expect(await updateZone(getDb(), ctxOf(t, t.store), zone.id, { wardCodes: [] })).toMatchObject({ name: 'Trung tâm', wards: [] })
  })

  it('lets two stores use the same ward and hides a foreign zone', async () => {
    const a = await createTenant('zs1')
    const b = await createTenant('zs2')
    await createZone(getDb(), ctxOf(a, a.store), { name: 'A', feeVnd: 1000, wardCodes: [BEN_THANH] })
    const theirs = await createZone(getDb(), ctxOf(b, b.store), { name: 'B', feeVnd: 1000, wardCodes: [BEN_THANH] })
    await expect(updateZone(getDb(), ctxOf(a, a.store), theirs.id, { wardCodes: [SAI_GON] })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await listZones(getDb(), ctxOf(a, a.store)))[0]!.wards).toHaveLength(1)
  })

  it('keeps the stored name of a ward that is no longer in the dataset when the zone is re-saved', async () => {
    const t = await createTenant('zg')
    const zone = await createZone(getDb(), ctxOf(t, t.store), { name: 'Trung tâm', feeVnd: 1000, wardCodes: [BEN_THANH] })
    await addZoneWards(t.store, zone.id, [{ code: '99999999', name: 'Phường Cũ' }])
    const updated = await updateZone(getDb(), ctxOf(t, t.store), zone.id, { wardCodes: ['99999999', BEN_THANH, SAI_GON] })
    expect(updated.wards.map(w => w.name)).toContain('Phường Cũ')
    expect(updated.wards).toHaveLength(3)
    await expect(updateZone(getDb(), ctxOf(t, t.store), zone.id, { wardCodes: ['88888888'] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('lets only one of two concurrent zones claim the same ward (Review Focus #2)', async () => {
    const t = await createTenant('zc')
    const results = await Promise.allSettled([
      createZone(getDb(), ctxOf(t, t.store), { name: 'A', feeVnd: 1000, wardCodes: [BEN_THANH] }),
      createZone(getDb(), ctxOf(t, t.store), { name: 'B', feeVnd: 1000, wardCodes: [BEN_THANH] }),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toMatchObject({ code: 'WARD_TAKEN' })
    expect(await listZones(getDb(), ctxOf(t, t.store))).toHaveLength(1)
  })
})
