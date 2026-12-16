import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import { useKitchenQueue } from '~/composables/useKitchenQueue'
import { fakeBoardServer } from '../../support/kitchen-server'

const { server } = vi.hoisted(() => ({ server: { current: null as null | ReturnType<typeof import('../../support/kitchen-server').fakeBoardServer> } }))
mockNuxtImport('useApi', () => () => (...args: [string, never]) => server.current!.api(...args))
mockNuxtImport('useToast', () => () => ({ add: vi.fn() }))

const order = (id: string, status: BoardOrder['status'], minutesAgo: number): BoardOrder => withCups({
  id, publicCode: id.toUpperCase(), orderNumber: '261214-0042', dailyNumber: 42, status, fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: null, customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10_000,
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(), items: [],
})

beforeEach(() => {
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
