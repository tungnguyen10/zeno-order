import { getRouterParam, setHeader } from 'h3'
import { getDb } from '../../../../db/client'
import { getDisplayLive } from '../../../../services/displays/displays'
import { defineApiHandler } from '../../../../utils/api-handler'

/** Dữ liệu TV tự cập nhật (vài giây một lần): ba cột của bếp, hoặc đơn của các bàn. Không có dữ liệu khách. */
export default defineApiHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  return getDisplayLive(getDb(), getRouterParam(event, 'token') ?? '')
})
