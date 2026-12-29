import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, watch } from 'vue'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import { useKitchenQueue } from '~/composables/useKitchenQueue'
import { fakeBoardServer } from '../../support/kitchen-server'

const { server, toastAdd } = vi.hoisted(() => ({ server: { current: null as null | ReturnType<typeof import('../../support/kitchen-server').fakeBoardServer> }, toastAdd: vi.fn() }))
mockNuxtImport('useApi', () => () => (...args: [string, never]) => server.current!.api(...args))
mockNuxtImport('useToast', () => () => ({ add: toastAdd }))

const order = (id: string, status: BoardOrder['status'], minutesAgo: number): BoardOrder => withCups({
  id, publicCode: id.toUpperCase(), orderNumber: '261214-0042', dailyNumber: 42, status, fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: null, customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10_000,
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(), items: [],
})

beforeEach(() => {
  toastAdd.mockReset()
  server.current = fakeBoardServer([order('a', 'NEW', 8), order('b', 'PREPARING', 12), order('c', 'NEW', 3), order('d', 'READY', 20)])
})

describe('useKitchenQueue', () => {
  it('merges new and in-progress orders, oldest first, and leaves out anything already ready', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    expect(kitchen.orders.value.map(o => o.id)).toEqual(['b', 'a', 'c'])
    expect(kitchen.waitingCount.value).toBe(2)
    expect(kitchen.loading.value).toBe(false)
    expect(kitchen.hasMore.value).toBe(false)
  })

  it('splits the kitchen into three lanes: waiting, in progress, and done waiting for hand-over', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    expect(kitchen.waiting.value.map(o => o.id)).toEqual(['a', 'c'])
    expect(kitchen.preparing.value.map(o => o.id)).toEqual(['b'])
    expect(kitchen.done.value.map(o => o.id)).toEqual(['d'])
  })

  it('starting an order moves it from "Chờ làm" to "Đang làm"', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.advance(kitchen.waiting.value.find(o => o.id === 'c')!, 'PREPARING')
    expect(kitchen.waiting.value.map(o => o.id)).toEqual(['a'])
    expect(kitchen.preparing.value.map(o => o.id)).toEqual(['b', 'c'])
  })

  it('a finished order shows in "Xong" straight away, from either lane, oldest first', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.advance(kitchen.preparing.value.find(o => o.id === 'b')!, 'READY')
    await kitchen.advance(kitchen.waiting.value.find(o => o.id === 'c')!, 'READY')
    expect(kitchen.done.value.map(o => o.id)).toEqual(['d', 'b', 'c'])
    expect(kitchen.orders.value.map(o => o.id)).toEqual(['a'])
  })

  it('still shows a just-finished order in "Xong" when more than a page of done orders wait for hand-over', async () => {
    const waitingHandOver = Array.from({ length: 35 }, (_, i) => order(`r${i}`, 'READY', 120 - i))
    server.current = fakeBoardServer([...waitingHandOver, order('b', 'PREPARING', 12)])
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.advance(kitchen.preparing.value.find(o => o.id === 'b')!, 'READY')
    const done = kitchen.done.value.map(o => o.id)
    expect(done).toContain('b')
    expect(done).toHaveLength(30)
    // Mới nhất được lấy, nhưng vẫn hiện chờ lâu nhất trước; đơn cũ nhất ngoài trang thì xem ở trang Đơn hàng.
    expect(done.at(-1)).toBe('b')
    expect(done).not.toContain('r0')
    expect(kitchen.hasMore.value).toBe(true)
  })

  it('calls the number of a done pick-up order again', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.call(kitchen.done.value[0]!)
    expect(server.current!.calls).toEqual(['d'])
    expect(kitchen.callLocked.value.has('d')).toBe(true)
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đã gọi 0042' }))
  })

  it('starting an order moves it to in-progress straight away, without waiting for the next poll', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.advance(kitchen.orders.value.find(o => o.id === 'c')!, 'PREPARING')
    expect(server.current!.statusOf('c')).toBe('PREPARING')
    expect(kitchen.orders.value.find(o => o.id === 'c')?.status).toBe('PREPARING')
    expect(kitchen.waitingCount.value).toBe(1)
  })

  it('finishing an order removes it from the queue, whether it was new or in progress', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.advance(kitchen.orders.value.find(o => o.id === 'b')!, 'READY')
    await kitchen.advance(kitchen.orders.value.find(o => o.id === 'a')!, 'READY')
    expect(kitchen.orders.value.map(o => o.id)).toEqual(['c'])
    expect(server.current!.patches.map(p => p.body)).toEqual([
      { expectedStatus: 'PREPARING', nextStatus: 'READY' },
      { expectedStatus: 'NEW', nextStatus: 'READY' },
    ])
  })

  it('marks an order busy while its update is in flight, from either list', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const pending = kitchen.advance(kitchen.orders.value.find(o => o.id === 'b')!, 'READY')
    expect(kitchen.busyIds.value.has('b')).toBe(true)
    await pending
    expect(kitchen.busyIds.value.size).toBe(0)
  })

  it('shows a card another device just took: the stale click is rejected and the list reloads', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const stale = kitchen.orders.value.find(o => o.id === 'c')!
    // Someone else started it first.
    await server.current!.api('/api/stores/s1/orders/c/status', { method: 'PATCH', body: { expectedStatus: 'NEW', nextStatus: 'PREPARING' } })
    await kitchen.advance(stale, 'PREPARING')
    expect(kitchen.orders.value.find(o => o.id === 'c')?.status).toBe('PREPARING')
  })

  it('picks up orders that arrive later on refresh', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    server.current!.add(order('e', 'NEW', 0))
    await kitchen.refresh(true)
    expect(kitchen.orders.value.map(o => o.id)).toContain('e')
    expect(kitchen.waitingCount.value).toBe(3)
  })

  it('reports not loaded without a store and clears when the store goes away', async () => {
    const store = ref<string | null>('s1')
    const kitchen = useKitchenQueue(store)
    await kitchen.reload()
    store.value = null
    await kitchen.reload()
    expect(kitchen.orders.value).toEqual([])
    expect(kitchen.lastUpdated.value).toBeNull()
  })
})

describe('useKitchenQueue cup ticks', () => {
  // "2× Trà đào, 1× Bạc xỉu": cups 1–2 and 3.
  const cupOrder = (id: string, status: BoardOrder['status'], minutesAgo: number): BoardOrder => {
    const { cupsDone: _done, cupsTotal: _total, ...base } = order(id, status, minutesAgo)
    return withCups({
      ...base,
      items: [
        { id: `${id}-1`, name: 'Trà đào', qty: 2, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 10_000 },
        { id: `${id}-2`, name: 'Bạc xỉu', qty: 1, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 5000 },
      ],
    })
  }
  const cups = (o: BoardOrder | undefined) => o?.items.flatMap(item => item.cups.filter(cup => cup.done).map(cup => cup.cupNo))
  const find = (kitchen: ReturnType<typeof useKitchenQueue>, id: string) => kitchen.orders.value.find(o => o.id === id)

  beforeEach(() => {
    server.current = fakeBoardServer([cupOrder('n', 'NEW', 5), cupOrder('p', 'PREPARING', 9)])
  })

  it('the last cup sends the order to "Xong"', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    for (const cupNo of [1, 2, 3]) await kitchen.tickCup(find(kitchen, 'p')!, cupNo, true)
    expect(find(kitchen, 'p')).toBeUndefined()
    expect(kitchen.done.value.map(o => o.id)).toEqual(['p'])
    expect(kitchen.preparing.value).toEqual([])
  })

  it('ticks a cup straight away, and the first tick of a new order starts it without the card leaving the queue', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const release = server.current!.holdCupPatches()
    const pending = kitchen.tickCup(find(kitchen, 'n')!, 2, true)
    // Optimistic: the box is ticked and the progress counts it before the server answers.
    expect(cups(find(kitchen, 'n'))).toEqual([2])
    expect(find(kitchen, 'n')?.cupsDone).toBe(1)
    expect(kitchen.busyCups.value).toEqual(new Set(['n#2']))
    release()
    await pending
    expect(server.current!.cupPatches).toEqual([{ id: 'n', cupNo: 2, done: true }])
    expect(server.current!.statusOf('n')).toBe('PREPARING')
    expect(find(kitchen, 'n')?.status).toBe('PREPARING')
    expect(cups(find(kitchen, 'n'))).toEqual([2])
    expect(kitchen.orders.value.map(o => o.id)).toEqual(['p', 'n'])
    expect(kitchen.waitingCount.value).toBe(0)
    expect(kitchen.busyCups.value.size).toBe(0)
  })

  it('keeps the card on screen at every step while a new order moves to in progress', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const seen: string[][] = []
    const stop = watch(() => kitchen.orders.value.map(o => o.id), ids => seen.push(ids), { flush: 'sync' })
    await kitchen.tickCup(find(kitchen, 'n')!, 1, true)
    stop()
    expect(seen.every(ids => ids.includes('n'))).toBe(true)
  })

  it('takes the order off the queue when its last cup is ticked, and says so', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.tickCup(find(kitchen, 'p')!, 1, true)
    await kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    expect(find(kitchen, 'p')?.status).toBe('PREPARING')
    expect(toastAdd).not.toHaveBeenCalled()
    await kitchen.tickCup(find(kitchen, 'p')!, 3, true)
    expect(server.current!.statusOf('p')).toBe('READY')
    expect(find(kitchen, 'p')).toBeUndefined()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'success', title: 'Đơn 0042 đã xong', description: 'Đủ 3 ly, đơn chuyển sang Sẵn sàng.' }))
  })

  it('lets several cups of one order be ticked in quick succession', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const release = server.current!.holdCupPatches()
    const first = kitchen.tickCup(find(kitchen, 'n')!, 1, true)
    const second = kitchen.tickCup(find(kitchen, 'n')!, 3, true)
    expect(cups(find(kitchen, 'n'))).toEqual([1, 3])
    release()
    await Promise.all([first, second])
    expect(server.current!.cupPatches.map(p => p.cupNo)).toEqual([1, 3])
    expect(cups(find(kitchen, 'n'))).toEqual([1, 3])
    expect(find(kitchen, 'n')?.status).toBe('PREPARING')
  })

  it('undoes a mistaken tick at once: the box flips back straight away and the last tap reaches the server', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const release = server.current!.holdCupPatches()
    const tick = kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    const untick = kitchen.tickCup(find(kitchen, 'p')!, 2, false)
    const again = kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    const undo = kitchen.tickCup(find(kitchen, 'p')!, 2, false)
    expect(cups(find(kitchen, 'p'))).toEqual([])
    release()
    await Promise.all([tick, untick, again, undo])
    // Only the first tap and the last one travel; taps in between collapse.
    expect(server.current!.cupPatches).toEqual([{ id: 'p', cupNo: 2, done: true }, { id: 'p', cupNo: 2, done: false }])
    expect(cups(server.current!.orderOf('p'))).toEqual([])
    expect(cups(find(kitchen, 'p'))).toEqual([])
    expect(kitchen.busyCups.value.size).toBe(0)
  })

  it('queues a second tap on the list that is still sending it, even after the card moved to the other list', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    // Cup 1 starts the order; cup 2 is still in flight on the "new" list when the card has moved to "doing".
    await kitchen.tickCup(find(kitchen, 'n')!, 1, true)
    const release = server.current!.holdCupPatches()
    const tick = kitchen.tickCup(find(kitchen, 'n')!, 2, true)
    await kitchen.refresh(true)
    const undo = kitchen.tickCup(find(kitchen, 'n')!, 2, false)
    expect(cups(find(kitchen, 'n'))).toEqual([1])
    release()
    await Promise.all([tick, undo])
    expect(server.current!.cupPatches.map(p => [p.cupNo, p.done])).toEqual([[1, true], [2, true], [2, false]])
    expect(cups(server.current!.orderOf('n'))).toEqual([1])
  })

  it('sends nothing more when a queued tap matches what the server already did', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const release = server.current!.holdCupPatches()
    const tick = kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    const untick = kitchen.tickCup(find(kitchen, 'p')!, 2, false)
    const again = kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    release()
    await Promise.all([tick, untick, again])
    expect(server.current!.cupPatches).toEqual([{ id: 'p', cupNo: 2, done: true }])
    expect(cups(find(kitchen, 'p'))).toEqual([2])
  })

  it('drops a queued tap when the first one fails, showing what the server really has', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const release = server.current!.holdCupPatches()
    server.current!.failNextPatches(Object.assign(new Error('offline'), { data: { code: 'INTERNAL', message: 'Mất kết nối' } }))
    const tick = kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    const untick = kitchen.tickCup(find(kitchen, 'p')!, 2, false)
    const again = kitchen.tickCup(find(kitchen, 'p')!, 2, true)
    release()
    await Promise.all([tick, untick, again])
    expect(server.current!.cupPatches).toHaveLength(1)
    expect(cups(find(kitchen, 'p'))).toEqual([])
  })

  it('unticks a cup and keeps the order in progress, even back at none done', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.tickCup(find(kitchen, 'n')!, 1, true)
    await kitchen.tickCup(find(kitchen, 'n')!, 1, false)
    expect(server.current!.cupPatches.at(-1)).toEqual({ id: 'n', cupNo: 1, done: false })
    expect(cups(find(kitchen, 'n'))).toEqual([])
    expect(find(kitchen, 'n')?.status).toBe('PREPARING')
  })

  it('puts the box back and warns when the order changed elsewhere, then reloads', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    const stale = find(kitchen, 'p')!
    // Another device finished the whole order.
    await server.current!.api('/api/stores/s1/orders/p/status', { method: 'PATCH', body: { expectedStatus: 'PREPARING', nextStatus: 'READY' } })
    const release = server.current!.holdCupPatches()
    const pending = kitchen.tickCup(stale, 2, true)
    expect(cups(find(kitchen, 'p'))).toEqual([2])
    release()
    await pending
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đơn vừa được người khác cập nhật' }))
    expect(find(kitchen, 'p')).toBeUndefined()
  })

  it('rolls the box back when the request fails', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    server.current!.failNextPatches(Object.assign(new Error('offline'), { data: { code: 'INTERNAL', message: 'Mất kết nối' } }))
    await kitchen.tickCup(find(kitchen, 'p')!, 1, true)
    expect(cups(find(kitchen, 'p'))).toEqual([])
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ color: 'error', title: 'Mất kết nối' }))
  })

  it('finishes the whole order right after a tick started it, from whichever list still shows it', async () => {
    const kitchen = useKitchenQueue(ref('s1'))
    await kitchen.reload()
    await kitchen.tickCup(find(kitchen, 'n')!, 1, true)
    await kitchen.advance(find(kitchen, 'n')!, 'READY')
    expect(server.current!.patches.at(-1)).toEqual({ id: 'n', body: { expectedStatus: 'PREPARING', nextStatus: 'READY' } })
    expect(find(kitchen, 'n')).toBeUndefined()
  })
})
