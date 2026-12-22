import { createDisplayLinkSchema } from '#shared/schemas/displays'
import { getRouterParam, setHeader, setResponseStatus } from 'h3'
import { requireStoreOwner } from '../../../../auth/guards'
import { getDb } from '../../../../db/client'
import { createDisplayLink } from '../../../../services/displays/displays'
import { defineApiHandler } from '../../../../utils/api-handler'
import { parseBody } from '../../../../utils/validation'

/** Tạo link riêng cho một TV: link (có mã) chỉ trả về lần này. */
export default defineApiHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const ctx = await requireStoreOwner(event, getRouterParam(event, 'storeId'))
  const input = await parseBody(event, createDisplayLinkSchema)
  const link = await createDisplayLink(getDb(), ctx, input, useRuntimeConfig(event).public.appBaseUrl)
  setResponseStatus(event, 201)
  return link
})
