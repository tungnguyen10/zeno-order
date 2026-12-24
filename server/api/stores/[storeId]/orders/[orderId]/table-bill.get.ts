import { getRouterParam, setHeader } from 'h3'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { getTableBill } from '../../../../../services/ordering/table-bill'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'

/** Phiếu thu cả bàn của bàn mà đơn này đang ngồi. */
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const orderId = requireUuidParam(event, 'orderId')
  setHeader(event, 'Cache-Control', 'no-store')
  return getTableBill(getDb(), ctx, orderId)
})
