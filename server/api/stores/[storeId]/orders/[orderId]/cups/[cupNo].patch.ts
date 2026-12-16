import { getRouterParam, setHeader } from 'h3'
import { cupTickSchema } from '#shared/schemas/orders'
import { requireStoreStaff } from '../../../../../../auth/guards'
import { getDb } from '../../../../../../db/client'
import { setCupDone } from '../../../../../../services/ordering/cup-progress'
import { defineApiHandler } from '../../../../../../utils/api-handler'
import { requireCupNoParam, requireUuidParam } from '../../../../../../utils/ids'
import { parseBody } from '../../../../../../utils/validation'

/** Bếp tick/bỏ tick một ly; tick đầu đưa đơn sang "Đang làm", tick cuối sang "Sẵn sàng" (Giai đoạn 2, F3). */
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const orderId = requireUuidParam(event, 'orderId')
  const cupNo = requireCupNoParam(event, 'cupNo')
  const body = await parseBody(event, cupTickSchema)
  setHeader(event, 'Cache-Control', 'no-store')
  return setCupDone(getDb(), ctx, { orderId, cupNo, done: body.done })
})
