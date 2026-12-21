import { getRouterParam, setHeader } from 'h3'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { resolveTableRequest } from '../../../../../services/ordering/table-requests'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'

export default defineApiHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  return resolveTableRequest(getDb(), ctx, requireUuidParam(event, 'requestId'))
})
