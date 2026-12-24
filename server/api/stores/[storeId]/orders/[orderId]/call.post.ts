import { getRouterParam, setHeader } from 'h3'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { callOrderNumber } from '../../../../../services/ordering/call-board'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'

/** "Gọi lại số" cho đơn mang đi đã xong; màn gọi số phát chuông ở lượt polling kế tiếp. Không có body. */
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const orderId = requireUuidParam(event, 'orderId')
  setHeader(event, 'Cache-Control', 'no-store')
  return callOrderNumber(getDb(), ctx, orderId)
})
