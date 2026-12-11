import { getRouterParam, setHeader } from 'h3'
import { confirmTransferSchema } from '#shared/schemas/transfer'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { confirmManualTransfer } from '../../../../../services/payments/confirm-transfer'
import { notifyNewOrder } from '../../../../../services/push/notify'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'
import { parseBody } from '../../../../../utils/validation'

export default defineApiHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const orderId = requireUuidParam(event, 'orderId')
  const body = await parseBody(event, confirmTransferSchema)
  const db = getDb()
  const result = await confirmManualTransfer(db, ctx, { orderId, expectedPaymentStatus: body.expectedPaymentStatus })
  await notifyNewOrder(db, { orgId: ctx.orgId, storeId: ctx.storeId }, { publicCode: result.publicCode, fulfillmentType: result.fulfillmentType, totalVnd: result.totalVnd })
  return { orderId: result.orderId }
})
