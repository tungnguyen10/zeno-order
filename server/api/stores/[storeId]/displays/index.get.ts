import { getRouterParam, setHeader } from 'h3'
import { requireStoreOwner } from '../../../../auth/guards'
import { getDb } from '../../../../db/client'
import { listDisplayLinks } from '../../../../services/displays/displays'
import { defineApiHandler } from '../../../../utils/api-handler'

/** Link TV còn dùng của cửa hàng (chỉ chủ quán quản lý). */
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreOwner(event, getRouterParam(event, 'storeId'))
  setHeader(event, 'Cache-Control', 'no-store')
  return listDisplayLinks(getDb(), ctx)
})
