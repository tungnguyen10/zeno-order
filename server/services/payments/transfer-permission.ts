import { and, eq } from 'drizzle-orm'
import type { StoreContext } from '../../auth/guards'
import type { DbOrTx } from '../../db/client'
import { organizationMembers, storeMembers } from '../../db/schema'

export async function canConfirmTransfer(db: DbOrTx, ctx: StoreContext): Promise<boolean> {
  if (ctx.role === 'OWNER') return true
  const [row] = await db.select({ allowed: storeMembers.canConfirmTransfers }).from(storeMembers).where(and(
    eq(storeMembers.orgId, ctx.orgId),
    eq(storeMembers.storeId, ctx.storeId),
    eq(storeMembers.userId, ctx.userId),
    eq(storeMembers.status, 'ACTIVE'),
  )).limit(1)
  return row?.allowed === true
}

export async function listTransferConfirmers(db: DbOrTx, scope: { orgId: string, storeId: string }): Promise<string[]> {
  const [owners, members] = await Promise.all([
    db.select({ userId: organizationMembers.userId }).from(organizationMembers).where(and(
      eq(organizationMembers.orgId, scope.orgId), eq(organizationMembers.status, 'ACTIVE'), eq(organizationMembers.role, 'OWNER'),
    )),
    db.select({ userId: storeMembers.userId, role: storeMembers.role, allowed: storeMembers.canConfirmTransfers }).from(storeMembers).where(and(
      eq(storeMembers.orgId, scope.orgId), eq(storeMembers.storeId, scope.storeId), eq(storeMembers.status, 'ACTIVE'),
    )),
  ])
  const ids = new Set(owners.map(o => o.userId))
  for (const m of members) if (m.role === 'OWNER' || m.allowed) ids.add(m.userId)
  return [...ids]
}
