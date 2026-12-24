import { and, eq, sql } from 'drizzle-orm'
import type { UpdateStoreInput } from '#shared/schemas/identity'
import type { StoreDetail } from '#shared/types/identity'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx } from '../../db/client'
import { isUniqueViolation } from '../../db/errors'
import { orders, stores } from '../../db/schema'
import { AppError } from '../../utils/errors'

type StoreRow = typeof stores.$inferSelect

/**
 * Mã cửa hàng bị khóa khi đã có đơn mang mã đó: số đơn đã in/đã gửi khách phải luôn khớp mã của cửa hàng.
 * Chỉ xét đơn của chính cửa hàng; mã chưa nhập (null) thì không bao giờ khóa.
 */
async function isCodeLocked(db: DbOrTx, storeId: string, code: string | null): Promise<boolean> {
  if (!code) return false
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), sql`starts_with(${orders.orderNumber}, ${`${code}-`})`))
    .limit(1)
  return row !== undefined
}

function toDetail(row: StoreRow, ctx: StoreContext, codeLocked: boolean): StoreDetail {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    slug: row.slug,
    code: row.code,
    codeLocked,
    role: ctx.role,
    isAcceptingOrders: row.isAcceptingOrders,
    dineInEnabled: row.dineInEnabled,
    pickupEnabled: row.pickupEnabled,
    deliveryEnabled: row.deliveryEnabled,
    openingHours: row.openingHours ?? null,
    pausedUntil: row.pausedUntil ? row.pausedUntil.toISOString() : null,
  }
}

const scope = (ctx: StoreContext) => and(eq(stores.id, ctx.storeId), eq(stores.orgId, ctx.orgId))

export async function getStoreDetail(db: DbOrTx, ctx: StoreContext): Promise<StoreDetail> {
  const [row] = await db.select().from(stores).where(scope(ctx)).limit(1)
  if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  return toDetail(row, ctx, await isCodeLocked(db, row.id, row.code))
}

const CODE_TAKEN_MESSAGE = 'Mã này đã được dùng cho cửa hàng khác trong tổ chức'

/**
 * Sửa cài đặt cửa hàng. Đổi `code` khóa dòng cửa hàng (`FOR UPDATE`) trước khi kiểm tra "đã có đơn mang mã cũ chưa":
 * cấp số đơn đọc mã với `FOR KEY SHARE` (daily-number.ts), nên đơn đang tạo phải xong trước và không có đơn mang mã
 * cũ nào lọt vào sau lần kiểm tra. Nhập mã lần đầu (từ null) luôn được, kể cả khi cửa hàng đã có đơn không mã.
 */
export async function updateStore(db: Db, ctx: StoreContext, patch: UpdateStoreInput): Promise<StoreDetail> {
  try {
    return await db.transaction(async (tx) => {
      // Chỉ khóa mạnh khi có đổi mã; sửa tên/giờ mở cửa không phải chờ các đơn đang tạo.
      const [current] = await tx.select().from(stores).where(scope(ctx)).for(patch.code === undefined ? 'no key update' : 'update').limit(1)
      if (!current) throw new AppError('NOT_FOUND', 'Không tìm thấy')

      const changesCode = patch.code !== undefined && patch.code !== current.code
      if (changesCode && await isCodeLocked(tx, current.id, current.code)) {
        throw new AppError('STATUS_CONFLICT', 'Cửa hàng đã có đơn mang mã này nên không đổi được mã', { reason: 'STORE_CODE_LOCKED' })
      }

      const [row] = await tx
        .update(stores)
        .set({ ...patch, updatedAt: new Date() })
        .where(scope(ctx))
        .returning()
      if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy')
      return toDetail(row, ctx, await isCodeLocked(tx, row.id, row.code))
    })
  }
  catch (err) {
    if (isUniqueViolation(err, 'stores_org_code_uq')) {
      throw new AppError('VALIDATION_FAILED', CODE_TAKEN_MESSAGE, [{ path: 'code', message: CODE_TAKEN_MESSAGE }])
    }
    throw err
  }
}

/** Tạm ngưng nhận đơn `minutes` phút kể từ bây giờ, hoặc mở lại khi 0. Chỉ đổi `pausedUntil`, không đụng giờ mở cửa. */
export async function setStorePause(db: DbOrTx, ctx: StoreContext, minutes: number, now: Date = new Date()): Promise<StoreDetail> {
  const pausedUntil = minutes > 0 ? new Date(now.getTime() + minutes * 60_000) : null
  const [row] = await db
    .update(stores)
    .set({ pausedUntil, updatedAt: now })
    .where(scope(ctx))
    .returning()
  if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  return toDetail(row, ctx, await isCodeLocked(db, row.id, row.code))
}
