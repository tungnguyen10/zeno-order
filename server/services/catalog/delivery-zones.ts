import { and, eq, inArray, max, ne } from 'drizzle-orm'
import type { CreateZoneInput, UpdateZoneInput } from '#shared/schemas/fulfillment'
import type { DeliveryZoneDTO, ZoneWardDTO } from '#shared/types/catalog'
import { findWard } from '#shared/vn-admin'
import { autoZoneName, sortWards } from '#shared/zone-name'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx, Tx } from '../../db/client'
import { isUniqueViolation } from '../../db/errors'
import { deliveryZones, deliveryZoneWards } from '../../db/schema'
import { groupWardsByZone, inStore, listZoneRows, listZoneWardRows, type CatalogScope } from '../../repositories/catalog'
import { AppError } from '../../utils/errors'

const WARD_UNIQUE = 'delivery_zone_wards_store_ward_uq'

function toDTO(row: typeof deliveryZones.$inferSelect, wards: ZoneWardDTO[]): DeliveryZoneDTO {
  return { id: row.id, name: row.name, feeVnd: row.feeVnd, active: row.active, position: row.position, wards: sortWards(wards) }
}

// Mã đã có trong khu vực giữ tên đã lưu, kể cả khi dữ liệu hành chính không còn mã đó.
function resolveWards(codes: string[], stored: ZoneWardDTO[] = []): ZoneWardDTO[] {
  const storedByCode = new Map(stored.map(ward => [ward.code, ward]))
  return codes.map((code) => {
    const kept = storedByCode.get(code)
    if (kept) return kept
    const ward = findWard(code)
    if (!ward) throw new AppError('VALIDATION_FAILED', 'Phường/xã không hợp lệ', { field: 'wardCodes', code })
    return { code, name: ward.name }
  })
}

/** Kiểm trước để báo rõ tên khu vực đang giữ phường; unique index vẫn là chốt chặn cho trường hợp đua. */
async function assertWardsFree(tx: Tx, ctx: StoreContext, wards: ZoneWardDTO[], zoneId?: string): Promise<void> {
  if (wards.length === 0) return
  const [taken] = await tx
    .select({ wardName: deliveryZoneWards.wardName, zoneName: deliveryZones.name })
    .from(deliveryZoneWards)
    .innerJoin(deliveryZones, and(eq(deliveryZones.storeId, deliveryZoneWards.storeId), eq(deliveryZones.id, deliveryZoneWards.zoneId)))
    .where(and(
      inStore(deliveryZoneWards, ctx),
      inArray(deliveryZoneWards.wardCode, wards.map(ward => ward.code)),
      zoneId ? ne(deliveryZoneWards.zoneId, zoneId) : undefined,
    ))
    .limit(1)
  if (taken) throw new AppError('WARD_TAKEN', `${taken.wardName} đã thuộc khu vực "${taken.zoneName}"`, { wardName: taken.wardName, zoneName: taken.zoneName })
}

async function insertWards(tx: Tx, ctx: StoreContext, zoneId: string, wards: ZoneWardDTO[]): Promise<void> {
  if (wards.length === 0) return
  await tx.insert(deliveryZoneWards).values(wards.map(ward => ({
    orgId: ctx.orgId, storeId: ctx.storeId, zoneId, wardCode: ward.code, wardName: ward.name,
  })))
}

async function guardWardRace<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  }
  catch (err) {
    if (isUniqueViolation(err, WARD_UNIQUE)) throw new AppError('WARD_TAKEN', 'Phường/xã vừa được khu vực khác sử dụng, vui lòng tải lại')
    throw err
  }
}

export async function listZones(db: DbOrTx, scope: CatalogScope): Promise<DeliveryZoneDTO[]> {
  const rows = await listZoneRows(db, scope)
  const grouped = groupWardsByZone(await listZoneWardRows(db, scope, rows.map(row => row.id)))
  return rows.map(row => toDTO(row, grouped.get(row.id) ?? []))
}

export async function createZone(db: Db, ctx: StoreContext, input: CreateZoneInput): Promise<DeliveryZoneDTO> {
  const wards = resolveWards(input.wardCodes ?? [])
  const name = input.name ?? autoZoneName(wards)
  if (!name) throw new AppError('VALIDATION_FAILED', 'Nhập tên khu vực hoặc chọn phường/xã', { field: 'name' })
  return guardWardRace(() => db.transaction(async (tx) => {
    await assertWardsFree(tx, ctx, wards)
    const [last] = await tx.select({ top: max(deliveryZones.position) }).from(deliveryZones).where(inStore(deliveryZones, ctx))
    const [row] = await tx.insert(deliveryZones)
      .values({ orgId: ctx.orgId, storeId: ctx.storeId, name, feeVnd: input.feeVnd, position: (last?.top ?? -1) + 1 })
      .returning()
    await insertWards(tx, ctx, row!.id, wards)
    return toDTO(row!, wards)
  }))
}

export async function updateZone(db: Db, ctx: StoreContext, zoneId: string, patch: UpdateZoneInput): Promise<DeliveryZoneDTO> {
  const { wardCodes, ...columns } = patch
  return guardWardRace(() => db.transaction(async (tx) => {
    const [row] = await tx.update(deliveryZones).set({ ...columns, updatedAt: new Date() })
      .where(and(eq(deliveryZones.id, zoneId), inStore(deliveryZones, ctx))).returning()
    if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy')
    const stored = groupWardsByZone(await listZoneWardRows(tx, ctx, [zoneId])).get(zoneId) ?? []
    const wards = wardCodes ? resolveWards(wardCodes, stored) : undefined
    if (wards) {
      await assertWardsFree(tx, ctx, wards, zoneId)
      await tx.delete(deliveryZoneWards).where(and(inStore(deliveryZoneWards, ctx), eq(deliveryZoneWards.zoneId, zoneId)))
      await insertWards(tx, ctx, zoneId, wards)
    }
    return toDTO(row, wards ?? stored)
  }))
}
