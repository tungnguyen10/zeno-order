import { getRouterParam, setHeader } from 'h3'
import { requireStoreStaff } from '../../../auth/guards'
import { getDb } from '../../../db/client'
import { getCallBoard } from '../../../services/ordering/call-board'
import { defineApiHandler } from '../../../utils/api-handler'

/** Màn gọi số (nhân viên đăng nhập). Chỉ số và thời điểm, không có dữ liệu khách. */
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  setHeader(event, 'Cache-Control', 'no-store')
  return getCallBoard(getDb(), ctx)
})
