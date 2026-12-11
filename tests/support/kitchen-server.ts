import { vi } from 'vitest'
import { TAB_STATUSES, type BoardTab } from '../../shared/order-flow'
import type { BoardOrder, BoardResponse } from '../../shared/types/orders'
import { emptyCounts } from '../../app/utils/order-board'

/** Minimal in-memory stand-in for the board API: GET by tab, PATCH status moves an order between tabs. */
export function fakeBoardServer(initial: BoardOrder[]) {
  let rows = initial.map(order => ({ ...order }))
  const patches: { id: string, body: Record<string, unknown> }[] = []
  let failPatch: Error | null = null

  const api = vi.fn(async (url: string, options: { method?: string, query?: { tab?: BoardTab }, body?: Record<string, unknown> } = {}) => {
    if (options.method === 'PATCH') {
      const id = url.split('/').at(-2)!
      patches.push({ id, body: options.body ?? {} })
      if (failPatch) throw failPatch
      const row = rows.find(item => item.id === id)!
      if (row.status !== options.body?.expectedStatus) throw Object.assign(new Error('conflict'), { data: { code: 'STATUS_CONFLICT', message: 'Đơn đã đổi' } })
      row.status = options.body!.nextStatus as BoardOrder['status']
      return { id, status: row.status }
    }
    const tab = options.query!.tab!
    const counts = emptyCounts()
    for (const key of Object.keys(counts) as BoardTab[]) counts[key] = rows.filter(row => TAB_STATUSES[key].includes(row.status)).length
    const res: BoardResponse = {
      orders: rows.filter(row => TAB_STATUSES[tab].includes(row.status)).map(row => ({ ...row })),
      nextCursor: null, counts, newOrderIds: [], guestCancels: [], serverTime: new Date().toISOString(),
    }
    return res
  })

  return {
    api,
    patches,
    statusOf: (id: string) => rows.find(row => row.id === id)?.status,
    add: (order: BoardOrder) => { rows = [...rows, { ...order }] },
    failNextPatches: (error: Error | null) => { failPatch = error },
  }
}
