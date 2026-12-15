import { getRouterParam, setHeader } from 'h3'
import { orderSearchQuerySchema } from '#shared/schemas/orders'
import { requireStoreStaff } from '../../../../auth/guards'
import { getDb } from '../../../../db/client'
import { searchStoreOrders } from '../../../../services/ordering/board'
import { defineApiHandler } from '../../../../utils/api-handler'
import { parseQuery } from '../../../../utils/validation'

/** Tìm lịch sử đơn của cửa hàng (nhân viên). Kết quả có tên/SĐT khách nên không bao giờ được cache. */
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const { q } = parseQuery(event, orderSearchQuerySchema)
  setHeader(event, 'Cache-Control', 'no-store')
  return searchStoreOrders(getDb(), ctx, q)
})
