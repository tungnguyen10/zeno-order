import { getRouterParam, setResponseHeader } from 'h3'
import { tableRequestSchema } from '#shared/table-requests'
import { getDb } from '../../../../db/client'
import { createTableRequest } from '../../../../services/ordering/table-requests'
import { defineApiHandler } from '../../../../utils/api-handler'
import { parseBody } from '../../../../utils/validation'

export default defineApiHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex')
  const input = await parseBody(event, tableRequestSchema)
  return createTableRequest(getDb(), getRouterParam(event, 'token') ?? '', input)
})
