import { and, eq, sql } from 'drizzle-orm'
import { formatOrderNumber } from '#shared/order-number'
import { toVnDate } from '#shared/vn-date'
import type { Tx } from '../../db/client'
import { storeDailyCounters, stores } from '../../db/schema'

export interface AllocatedOrderNumber {
  /** Ngày đặt theo giờ Việt Nam, `YYYY-MM-DD`. */
  orderDate: string
  /** Số thứ tự trong ngày của cửa hàng, từ 1, không có trần. */
  dailyNumber: number
  /** `{MÃ}-YYMMDD-NNNN` khi cửa hàng có mã, `YYMMDD-NNNN` khi chưa; duy nhất theo cửa hàng. */
  orderNumber: string
}

/**
 * Cấp số thứ tự kế tiếp của cửa hàng trong ngày Việt Nam. Phải gọi trong transaction tạo đơn:
 * - upsert khóa dòng đếm đến lúc commit, nên hai đơn đồng thời không bao giờ trùng số;
 * - transaction rollback thì số cũng được hoàn lại, nên dãy số không bị lủng.
 * - mã cửa hàng được đọc với khóa `FOR KEY SHARE`, giữ đến lúc commit: đổi mã (`setStoreCode`, khóa `FOR UPDATE`) phải
 *   chờ đơn đang tạo xong, nên không bao giờ có đơn mang mã cũ được tạo sau khi kiểm tra "mã chưa có đơn". Khóa này
 *   không chặn các thao tác sửa cửa hàng khác (tạm ngưng, giờ mở cửa) và không chặn các đơn khác.
 * Mặc định ngày lấy từ `now()` của Postgres (thời điểm bắt đầu transaction), cùng nguồn với `orders.created_at`, nên
 * đơn đặt sát nửa đêm không bao giờ có ngày lệch với giờ tạo. `now` chỉ dùng cho test.
 */
export async function allocateOrderNumber(
  tx: Tx,
  args: { orgId: string, storeId: string, now?: Date },
): Promise<AllocatedOrderNumber> {
  const [store] = await tx
    .select({ code: stores.code })
    .from(stores)
    .where(and(eq(stores.id, args.storeId), eq(stores.orgId, args.orgId)))
    .for('key share')
  if (!store) throw new Error('Could not allocate an order number: store not found')

  const orderDate = args.now ? toVnDate(args.now) : sql`(now() at time zone 'Asia/Ho_Chi_Minh')::date`
  const [row] = await tx
    .insert(storeDailyCounters)
    .values({ orgId: args.orgId, storeId: args.storeId, orderDate, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [storeDailyCounters.storeId, storeDailyCounters.orderDate],
      set: { lastNumber: sql`${storeDailyCounters.lastNumber} + 1` },
    })
    .returning({ orderDate: storeDailyCounters.orderDate, lastNumber: storeDailyCounters.lastNumber })
  if (!row) throw new Error('Could not allocate an order number')
  return { orderDate: row.orderDate, dailyNumber: row.lastNumber, orderNumber: formatOrderNumber(store.code, row.orderDate, row.lastNumber) }
}
