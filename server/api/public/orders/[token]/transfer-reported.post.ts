import { getRouterParam, setHeader } from 'h3'
import { getDb } from '../../../../db/client'
import { findOrderRefByGuestToken } from '../../../../services/payments/attempts'
import { REPAY_RATE_LIMIT } from '../../../../services/payments/constants'
import { reportTransfer } from '../../../../services/payments/report-transfer'
import { consumeRateLimit } from '../../../../services/ordering/rate-limit'
import { notifyTransferPending } from '../../../../services/push/notify'
import { defineApiHandler } from '../../../../utils/api-handler'
import { AppError } from '../../../../utils/errors'

export default defineApiHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const db = getDb()
  const ref = await findOrderRefByGuestToken(db, getRouterParam(event, 'token') ?? '')
  if (!ref) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  if (!(await consumeRateLimit(db, `repay:${ref.orderId}`, REPAY_RATE_LIMIT))) {
    throw new AppError('RATE_LIMITED', 'Bạn thao tác quá nhanh, vui lòng thử lại sau')
  }
  const result = await reportTransfer(db, ref)
  if (result.reported) {
    await notifyTransferPending(db, { orgId: ref.orgId, storeId: ref.storeId }, { publicCode: result.publicCode, totalVnd: result.totalVnd }, true)
  }
  return { reportedAt: result.reportedAt.toISOString() }
})
