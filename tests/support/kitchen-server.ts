import { vi } from 'vitest'
import { TAB_STATUSES, type BoardTab } from '../../shared/order-flow'
import type { BoardOrder, BoardResponse, CupTickResult } from '../../shared/types/orders'
import { applyCupDone, emptyCounts } from '../../app/utils/order-board'

const conflict = () => Object.assign(new Error('conflict'), { data: { code: 'STATUS_CONFLICT', message: 'Đơn đã đổi' } })

/**
 * Minimal in-memory stand-in for the board API: GET by tab, PATCH status moves an order between tabs, PATCH cups ticks a
 * cup the way the server does (first tick → PREPARING, last tick → READY).
 */
export function fakeBoardServer(initial: BoardOrder[]) {
  let rows = initial.map(order => ({ ...order }))
  const patches: { id: string, body: Record<string, unknown> }[] = []
  const cupPatches: { id: string, cupNo: number, done: boolean }[] = []
  let failPatch: Error | null = null
  let gate: Promise<void> | null = null

  function tickCup(id: string, cupNo: number, done: boolean): CupTickResult {
    const index = rows.findIndex(item => item.id === id)
    let row = rows[index]!
    if (row.status !== 'NEW' && row.status !== 'PREPARING') throw conflict()
    row = applyCupDone(row, cupNo, done)
    if (done && row.status === 'NEW') row = { ...row, status: 'PREPARING' }
    if (row.cupsDone === row.cupsTotal) row = { ...row, status: 'READY' }
    rows[index] = row
    return { id, status: row.status, paymentStatus: row.paymentStatus, cupNo, done, cupsDone: row.cupsDone, cupsTotal: row.cupsTotal }
  }

  const calls: string[] = []

  const api = vi.fn(async (url: string, options: { method?: string, query?: { tab?: BoardTab, limit?: number, sort?: 'oldest' | 'newest' }, body?: Record<string, unknown> } = {}) => {
    if (options.method === 'POST' && url.endsWith('/call')) {
      const id = url.split('/').at(-2)!
      const row = rows.find(item => item.id === id)!
      if (row.fulfillmentType !== 'PICKUP' || row.status !== 'READY') throw conflict()
      calls.push(id)
      return { id, dailyNumber: row.dailyNumber, lastCalledAt: new Date().toISOString() }
    }
    if (options.method === 'PATCH' && url.includes('/cups/')) {
      const [, id, cupNo] = /\/orders\/([^/]+)\/cups\/(\d+)$/.exec(url)!
      const done = options.body?.done === true
      cupPatches.push({ id: id!, cupNo: Number(cupNo), done })
      if (gate) await gate
      if (failPatch) throw failPatch
      return tickCup(id!, Number(cupNo), done)
    }
    if (options.method === 'PATCH') {
      const id = url.split('/').at(-2)!
      patches.push({ id, body: options.body ?? {} })
      if (failPatch) throw failPatch
      const row = rows.find(item => item.id === id)!
      if (row.status !== options.body?.expectedStatus) throw conflict()
      row.status = options.body!.nextStatus as BoardOrder['status']
      return { id, status: row.status }
    }
    const tab = options.query!.tab!
    const counts = emptyCounts()
    for (const key of Object.keys(counts) as BoardTab[]) counts[key] = rows.filter(row => TAB_STATUSES[key].includes(row.status)).length
    // Như server: `limit` cắt trang, `sort: 'newest'` lấy đơn mới nhất trước (không có thì giữ thứ tự đã cho).
    let matching = rows.filter(row => TAB_STATUSES[tab].includes(row.status))
    if (options.query?.sort === 'newest') matching = [...matching].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const limit = options.query?.limit ?? matching.length
    const res: BoardResponse = {
      orders: matching.slice(0, limit).map(row => ({ ...row })),
      nextCursor: matching.length > limit ? 'more' : null, counts, newOrderIds: [], preparingOrderIds: rows.filter(row => row.status === 'PREPARING').map(row => row.id), guestCancels: [], serverTime: new Date().toISOString(),
    }
    return res
  })

  return {
    api,
    patches,
    cupPatches,
    /** Orders whose number was called again ("Gọi lại số"). */
    calls,
    statusOf: (id: string) => rows.find(row => row.id === id)?.status,
    orderOf: (id: string) => rows.find(row => row.id === id),
    /** Cup ticks wait until the returned function is called: lets a test look at the screen while a tick is in flight. */
    holdCupPatches: () => {
      let release!: () => void
      gate = new Promise((resolve) => { release = resolve })
      return () => {
        gate = null
        release()
      }
    },
    add: (order: BoardOrder) => { rows = [...rows, { ...order }] },
    failNextPatches: (error: Error | null) => { failPatch = error },
  }
}
