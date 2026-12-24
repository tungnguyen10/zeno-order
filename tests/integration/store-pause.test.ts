import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { setStorePause } from '../../server/services/store/settings'
import { AppError } from '../../server/utils/errors'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant
const ctxOf = (role: 'OWNER' | 'STAFF', userId: string, t: Tenant = tenant): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role, userId })
const rowOf = async (t: Tenant = tenant) => (await getDb().select().from(stores).where(eq(stores.id, t.store.id)))[0]!

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('pause')
})

afterAll(async () => {
  await closeDb()
})

describe('setStorePause', () => {
  const NOW = new Date('2026-12-11T07:00:00Z')

  it('lets staff pause for 30 minutes and 1 hour, counted from now', async () => {
    const staff = await addStaff(tenant.store)
    const thirty = await setStorePause(getDb(), ctxOf('STAFF', staff.userId), 30, NOW)
    expect(thirty.pausedUntil).toBe('2026-12-11T07:30:00.000Z')
    expect((await rowOf()).pausedUntil?.toISOString()).toBe('2026-12-11T07:30:00.000Z')
    const hour = await setStorePause(getDb(), ctxOf('STAFF', staff.userId), 60, NOW)
    expect(hour.pausedUntil).toBe('2026-12-11T08:00:00.000Z')
  })

  it('resumes ordering with 0, whoever paused it', async () => {
    const staff = await addStaff(tenant.store)
    await setStorePause(getDb(), ctxOf('OWNER', tenant.owner.userId), 60, NOW)
    const resumed = await setStorePause(getDb(), ctxOf('STAFF', staff.userId), 0, NOW)
    expect(resumed.pausedUntil).toBeNull()
    expect((await rowOf()).pausedUntil).toBeNull()
  })

  it('changes nothing but the pause: orders stay switched on, hours and name untouched', async () => {
    const before = await rowOf()
    await setStorePause(getDb(), ctxOf('OWNER', tenant.owner.userId), 30, NOW)
    const after = await rowOf()
    expect({ ...after, pausedUntil: null, updatedAt: null }).toEqual({ ...before, pausedUntil: null, updatedAt: null })
  })

  it('only touches the caller\'s own store', async () => {
    const other = await createTenant('pause-other')
    await setStorePause(getDb(), ctxOf('OWNER', tenant.owner.userId), 60, NOW)
    expect((await rowOf(other)).pausedUntil).toBeNull()
  })

  it('reports not found for a store the context does not belong to', async () => {
    const error = await setStorePause(getDb(), { orgId: tenant.org.id, storeId: '00000000-0000-4000-8000-000000000000', role: 'OWNER', userId: tenant.owner.userId }, 30, NOW)
      .then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(AppError)
    expect((error as AppError).code).toBe('NOT_FOUND')
  })
})
