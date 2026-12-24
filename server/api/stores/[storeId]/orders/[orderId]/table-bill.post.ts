import { collectTableBillSchema } from '#shared/schemas/orders'
import { getRouterParam, setHeader } from 'h3'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { collectTableBill } from '../../../../../services/ordering/table-bill'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'
import { parseBody } from '../../../../../utils/validation'

/** Thu tiền mặt cả bàn một lần (đúng các đơn trên phiếu nhân viên đang xem). */
export default defineApiHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const orderId = requireUuidParam(event, 'orderId')
  const body = await parseBody(event, collectTableBillSchema)
  return collectTableBill(getDb(), ctx, orderId, body)
})
