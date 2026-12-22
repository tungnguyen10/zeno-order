import { getRouterParam, setHeader } from 'h3'
import { getDb } from '../../../db/client'
import { getDisplayInfo } from '../../../services/displays/displays'
import { defineApiHandler } from '../../../utils/api-handler'

/** TV mở bằng link riêng: loại màn và tên cửa hàng. Mã sai hoặc đã thu hồi: 404. */
export default defineApiHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  return getDisplayInfo(getDb(), getRouterParam(event, 'token') ?? '')
})
