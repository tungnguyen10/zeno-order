import { getRouterParam, setHeader } from 'h3'
import { requireStoreOwner } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { revokeDisplayLink } from '../../../../../services/displays/displays'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'

export default defineApiHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const ctx = await requireStoreOwner(event, getRouterParam(event, 'storeId'))
  return revokeDisplayLink(getDb(), ctx, requireUuidParam(event, 'displayId'))
})
