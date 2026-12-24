import { getRouterParam } from 'h3'
import { productAvailabilityInputSchema } from '#shared/schemas/catalog'
import { requireStoreStaff } from '../../../../../auth/guards'
import { getDb } from '../../../../../db/client'
import { setProductAvailability } from '../../../../../services/catalog/products'
import { defineApiHandler } from '../../../../../utils/api-handler'
import { requireUuidParam } from '../../../../../utils/ids'
import { parseBody } from '../../../../../utils/validation'

// Staff may mark an item sold out from the kitchen; the full product PATCH stays owner-only.
export default defineApiHandler(async (event) => {
  const ctx = await requireStoreStaff(event, getRouterParam(event, 'storeId'))
  const productId = requireUuidParam(event, 'productId')
  const { isAvailable } = await parseBody(event, productAvailabilityInputSchema)
  return setProductAvailability(getDb(), ctx, productId, isAvailable)
})
