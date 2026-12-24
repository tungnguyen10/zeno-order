import { sql } from 'drizzle-orm'
import type { Tx } from '../../db/client'
import { customers } from '../../db/schema'

/**
 * Tạo hoặc cập nhật khách theo (tổ chức, SĐT) trong transaction tạo đơn; trả `null` khi đơn không có SĐT (thường là
 * đơn tại bàn). `phone` phải ở dạng đã chuẩn hóa `0xxxxxxxxx` (checkout đã chuẩn hóa). Tên mới ghi đè tên cũ, nhưng đơn
 * không có tên thì giữ tên cũ. Dữ liệu khách chỉ dùng nội bộ trong quán, không ghi vào log.
 */
export async function upsertCustomerForOrder(
  tx: Tx,
  args: { orgId: string, phone: string | null, name: string | null },
): Promise<string | null> {
  if (!args.phone) return null
  const name = args.name?.trim() || null
  const [row] = await tx
    .insert(customers)
    .values({ orgId: args.orgId, phone: args.phone, name, firstOrderAt: sql`now()` })
    .onConflictDoUpdate({
      target: [customers.orgId, customers.phone],
      set: { name: sql`coalesce(excluded.name, ${customers.name})`, updatedAt: sql`now()` },
    })
    .returning({ id: customers.id })
  if (!row) throw new Error('Could not upsert customer')
  return row.id
}
