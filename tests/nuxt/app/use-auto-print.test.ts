import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import type { BoardOrder } from '#shared/types/orders'
import { useAutoPrint } from '~/composables/useAutoPrint'
import { autoPrintKey, markPrinted } from '~/utils/auto-print'
import { withCups } from '../../support/board-fixtures'

const mocks = vi.hoisted(() => ({
  print: vi.fn(),
  printLabels: vi.fn(),
  api: vi.fn(),
  toast: vi.fn(),
  autoPrint: { value: true },
  autoPrintLabels: { value: true },
}))
mockNuxtImport('usePrinter', () => () => ({ print: mocks.print, printLabels: mocks.printLabels, autoPrint: mocks.autoPrint, autoPrintLabels: mocks.autoPrintLabels }))
mockNuxtImport('useApi', () => () => mocks.api)
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))

const order = (id: string, status: BoardOrder['status'] = 'NEW'): BoardOrder => withCups({
  id, publicCode: id.toUpperCase(), orderNumber: '261217-0042', dailyNumber: 42, status, fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: null, customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10_000,
  createdAt: new Date().toISOString(), items: [{ id: `${id}-1`, name: 'Trà đào', qty: 2, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 10_000 }],
})

/** Web Locks stand-in: `grant()` hands the lock to the waiting tab, `held` says whether it was released. */
function fakeLocks(grantNow: boolean) {
  let pending: (() => Promise<void>) | null = null
  const state = { released: false, requested: [] as string[] }
  const locks = {
    request: vi.fn((name: string, _opts: unknown, callback: () => Promise<void>) => {
      state.requested.push(name)
      pending = callback
      if (grantNow) return callback().then(() => { state.released = true })
      return new Promise(() => {})
    }),
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  return { state, grant: () => pending!().then(() => { state.released = true }) }
}

async function mountAutoPrint(onScreen: BoardOrder[] = []) {
  const storeId = ref<string | null>('s1')
  const newIds = ref<string[]>([])
  const preparingIds = ref<string[]>([])
  const readyIds = ref<string[]>([])
  const loaded = ref(false)
  const list = ref(onScreen)
  let api!: ReturnType<typeof useAutoPrint>
  const wrapper = await mountSuspended(defineComponent({
    setup() {
      api = useAutoPrint(storeId, { newIds, preparingIds, readyIds, loaded, find: id => list.value.find(o => o.id === id) })
      return () => h('div')
    },
  }))
  const poll = async (next: { new?: string[], preparing?: string[], ready?: string[] }) => {
    if (next.new) newIds.value = next.new
    if (next.preparing) preparingIds.value = next.preparing
    if (next.ready) readyIds.value = next.ready
    loaded.value = true
    await flushPromises()
    await api.settled()
  }
  return { wrapper, poll, storeId, list, api }
}

beforeEach(() => {
  localStorage.clear()
  mocks.print.mockReset().mockResolvedValue(true)
  mocks.printLabels.mockReset().mockResolvedValue(true)
  mocks.api.mockReset()
  mocks.toast.mockReset()
  mocks.autoPrint.value = true
  mocks.autoPrintLabels.value = true
  fakeLocks(true)
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks')
})

describe('useAutoPrint', () => {
  it('prints nothing for what is already there on first load, then the kitchen ticket of each new order', async () => {
    const a = order('a')
    const b = order('b')
    const { wrapper, poll } = await mountAutoPrint([a, b])
    await poll({ new: ['a'], preparing: [] })
    expect(mocks.print).not.toHaveBeenCalled()
    await poll({ new: ['a', 'b'] })
    expect(mocks.print).toHaveBeenCalledTimes(1)
    expect(mocks.print).toHaveBeenCalledWith(b)
    wrapper.unmount()
  })

  it('prints the cup labels of an order that just started, once', async () => {
    const a = order('a', 'PREPARING')
    const { wrapper, poll } = await mountAutoPrint([a])
    await poll({ new: ['a'], preparing: [] })
    await poll({ new: [], preparing: ['a'] })
    await poll({ new: [], preparing: ['a'] })
    expect(mocks.printLabels).toHaveBeenCalledTimes(1)
    expect(mocks.printLabels).toHaveBeenCalledWith(a)
    expect(mocks.print).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('prints the cup labels of an order that went straight from new to done (one cup ticked, "Xong cả đơn")', async () => {
    const a = order('a', 'READY')
    const { wrapper, poll } = await mountAutoPrint([a])
    await poll({ new: [], preparing: [], ready: [] })
    await poll({ new: ['a'] })
    expect(mocks.print).toHaveBeenCalledWith(a)
    await poll({ new: [], preparing: [], ready: ['a'] })
    await poll({ ready: ['a'] })
    expect(mocks.printLabels).toHaveBeenCalledTimes(1)
    expect(mocks.printLabels).toHaveBeenCalledWith(a)
    wrapper.unmount()
  })

  it('does not print labels twice when an order goes on from "Đang làm" to done', async () => {
    const { wrapper, poll } = await mountAutoPrint([order('a', 'READY')])
    await poll({ new: ['a'], preparing: [], ready: [] })
    await poll({ new: [], preparing: ['a'] })
    await poll({ preparing: [], ready: ['a'] })
    expect(mocks.printLabels).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('does not print labels for an old done order that comes back into the list (it was not new a moment ago)', async () => {
    const { wrapper, poll } = await mountAutoPrint([order('old', 'READY'), order('x', 'READY')])
    await poll({ new: [], preparing: [], ready: ['x'] })
    await poll({ ready: ['old'] })
    expect(mocks.printLabels).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('follows each switch separately', async () => {
    mocks.autoPrint.value = false
    const { wrapper, poll } = await mountAutoPrint([order('a'), order('b', 'PREPARING')])
    await poll({ new: [], preparing: [] })
    await poll({ new: ['a'], preparing: ['b'] })
    expect(mocks.print).not.toHaveBeenCalled()
    expect(mocks.printLabels).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('loads an order that is not on screen (another tab of the Orders page) and prints it', async () => {
    const hidden = order('hidden')
    mocks.api.mockResolvedValue({ order: hidden, events: [], payment: null, customer: null })
    const { wrapper, poll } = await mountAutoPrint([])
    await poll({ new: [], preparing: [] })
    await poll({ new: ['hidden'] })
    expect(mocks.api).toHaveBeenCalledWith('/api/stores/s1/orders/hidden')
    expect(mocks.print).toHaveBeenCalledWith(hidden)
    wrapper.unmount()
  })

  it('does not print again what this device already printed (another tab, or "In tem" by hand)', async () => {
    markPrinted(autoPrintKey('labels', 'a'))
    markPrinted(autoPrintKey('ticket', 'b'))
    const { wrapper, poll } = await mountAutoPrint([order('a', 'PREPARING'), order('b')])
    await poll({ new: [], preparing: [] })
    await poll({ new: ['b'], preparing: ['a'] })
    expect(mocks.print).not.toHaveBeenCalled()
    expect(mocks.printLabels).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('prints only in the tab holding the lock; a tab that gets it later prints new orders but not old ones', async () => {
    const locks = fakeLocks(false)
    const { wrapper, poll, api } = await mountAutoPrint([order('a'), order('b'), order('c')])
    expect(locks.state.requested).toEqual(['zeno-autoprint:s1'])
    await poll({ new: [], preparing: [] })
    await poll({ new: ['a'] })
    expect(api.leader.value).toBe(false)
    expect(mocks.print).not.toHaveBeenCalled()

    void locks.grant()
    await flushPromises()
    expect(api.leader.value).toBe(true)
    await poll({ new: ['a', 'b'] })
    expect(mocks.print.mock.calls.map(([o]) => (o as BoardOrder).id)).toEqual(['b'])

    // Leaving the page hands the lock back.
    wrapper.unmount()
    await flushPromises()
    expect(locks.state.released).toBe(true)
  })

  it('warns when the printer could not print', async () => {
    mocks.printLabels.mockResolvedValue(false)
    const { wrapper, poll } = await mountAutoPrint([order('a', 'PREPARING')])
    await poll({ new: [], preparing: [] })
    await poll({ preparing: ['a'] })
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning', title: 'Chưa tự in được tem, kiểm tra máy in' }))
    wrapper.unmount()
  })

  it('starts over when the store changes: no print for the new store\'s first load', async () => {
    const { wrapper, poll, storeId } = await mountAutoPrint([order('a'), order('x')])
    await poll({ new: ['a'], preparing: [] })
    storeId.value = 's2'
    await flushPromises()
    await poll({ new: ['x'] })
    expect(mocks.print).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
