import { getRouterParam } from 'h3'
import { storePauseInputSchema } from '#shared/schemas/identity'
import { requireStoreStaff } from '../../../auth/guards'
import { getDb } from '../../../db/client'
import { setStorePause } from '../../../services/store/settings'
import { defineApiHandler } from '../../../utils/api-handler'
import { parseBody } from '../../../utils/validation'

// Staff may pause orders for 30 / 60 minutes (or resume) from the kitchen; every other store setting stays owner-only.
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const { minutes } = await parseBody(event, storePauseInputSchema)
  return setStorePause(getDb(), ctx, minutes)
})
