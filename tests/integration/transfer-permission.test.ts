import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { listTeam, setMemberTransferPermission } from '../../server/services/identity/team'
import { canConfirmTransfer, listTransferConfirmers } from '../../server/services/payments/transfer-permission'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { ownerCtx } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

const staffCtx = (t: Awaited<ReturnType<typeof createTenant>>, userId: string): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'STAFF', userId })

describe('transfer permission', () => {
  it('always allows owners, allows staff only after the owner grants it', async () => {
    const t = await createTenant('tp1')
    const staff = await addStaff(t.store)
    expect(await canConfirmTransfer(getDb(), ownerCtx(t))).toBe(true)
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(false)
    await setMemberTransferPermission(getDb(), ownerCtx(t), staff.userId, true)
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(true)
    await setMemberTransferPermission(getDb(), ownerCtx(t), staff.userId, false)
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(false)
  })

  it('reports the flag in the team list and lists only permitted users as confirmers', async () => {
    const t = await createTenant('tp2')
    const allowed = await addStaff(t.store)
    const other = await addStaff(t.store)
    await setMemberTransferPermission(getDb(), ownerCtx(t), allowed.userId, true)
    const team = await listTeam(getDb(), ownerCtx(t))
    expect(team.members.find(m => m.userId === allowed.userId)?.canConfirmTransfers).toBe(true)
    expect(team.members.find(m => m.userId === other.userId)?.canConfirmTransfers).toBe(false)
    expect(team.members.find(m => m.userId === t.owner.userId)?.canConfirmTransfers).toBe(true)
    const ids = await listTransferConfirmers(getDb(), { orgId: t.org.id, storeId: t.store.id })
    expect(ids.sort()).toEqual([t.owner.userId, allowed.userId].sort())
  })

  it('does not count disabled staff as confirmers or let them confirm', async () => {
    const t = await createTenant('tp3')
    const staff = await addStaff(t.store, { status: 'DISABLED' })
    await setMemberTransferPermission(getDb(), ownerCtx(t), staff.userId, true)
    expect(await listTransferConfirmers(getDb(), { orgId: t.org.id, storeId: t.store.id })).toEqual([t.owner.userId])
    expect(await canConfirmTransfer(getDb(), staffCtx(t, staff.userId))).toBe(false)
  })

  it('cannot change an unknown member', async () => {
    const t = await createTenant('tp4')
    await expect(setMemberTransferPermission(getDb(), ownerCtx(t), 'nobody', true)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
