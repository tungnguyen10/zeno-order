import { getRouterParam, setResponseHeader } from 'h3'
import { guestCancelSchema } from '#shared/schemas/orders'
import { getDb } from '../../../../db/client'
import { cancelOrderByGuest } from '../../../../services/ordering/guest-cancel'
import { defineApiHandler } from '../../../../utils/api-handler'
import { parseBody } from '../../../../utils/validation'

export default defineApiHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex')
  const input = await parseBody(event, guestCancelSchema)
  return cancelOrderByGuest(getDb(), getRouterParam(event, 'token') ?? '', input)
})
