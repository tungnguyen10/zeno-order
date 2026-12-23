import { mockNuxtImport, registerEndpoint, renderSuspended } from '@nuxt/test-utils/runtime'
import { screen, waitFor, within } from '@testing-library/vue'
import { setResponseStatus } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicMenu } from '#shared/types/catalog'
import type { PublicDisplayInfo, PublicDisplayLive } from '#shared/types/displays'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import DisplayPage from '~/pages/tv/[token].vue'

const TOKEN = 'k'.repeat(43)
const mocks = vi.hoisted(() => ({ ticks: [] as (() => unknown)[] }))
mockNuxtImport('useVisiblePolling', () => (task: () => unknown) => { mocks.ticks.push(task) })
mockNuxtImport('useScreenWakeLock', () => () => undefined)
mockNuxtImport('useRoute', () => () => ({ params: { token: 'k'.repeat(43) } }))

let info: { status: number, body: PublicDisplayInfo | object }
let live: { status: number, body: PublicDisplayLive | object }
registerEndpoint(`/api/public/displays/${TOKEN}`, (event) => {
  setResponseStatus(event, info.status)
  return info.body
})
registerEndpoint(`/api/public/displays/${TOKEN}/live`, (event) => {
  setResponseStatus(event, live.status)
  return live.body
})
registerEndpoint('/api/public/stores/may/menu', (): PublicMenu => ({
  store: { name: 'Trà Sữa Mây', slug: 'may', isAcceptingOrders: true, logoUrl: null, openNow: true, closedHint: null, openingHours: null, pausedUntil: null },
  modes: { dineIn: true, pickup: true, delivery: { available: false } } as PublicMenu['modes'],
  categories: [{ id: 'tea', name: 'Trà sữa', imageUrl: null }],
  products: [
    { id: 'p1', categoryId: 'tea', name: 'Trà sữa trân châu', description: null, basePriceVnd: 35_000, isAvailable: true, imageUrl: null, optionGroups: [] },
    { id: 'p2', categoryId: 'tea', name: 'Trà dâu', description: null, basePriceVnd: 39_000, isAvailable: false, imageUrl: null, optionGroups: [] },
  ],
}))

const order = (id: string, status: BoardOrder['status']): BoardOrder => withCups({
  id, publicCode: id.toUpperCase().padEnd(6, '0'), orderNumber: '261222-0001', dailyNumber: 1, status, fulfillmentType: 'DINE_IN', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: 'Bàn 02', customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10_000,
  createdAt: new Date().toISOString(), items: [{ id: `${id}-1`, name: 'Trà đào', qty: 1, options: [], note: null, unitPriceVnd: 10_000, lineTotalVnd: 10_000 }],
})

async function tick() {
  for (const task of mocks.ticks) await task()
}

beforeEach(() => {
  mocks.ticks = []
  clearNuxtData()
})

describe('TV page opened from a store link', { timeout: 30_000 }, () => {
  it('shows the kitchen lanes for a kitchen link, view-only', async () => {
    info = { status: 200, body: { kind: 'KITCHEN', store: { name: 'Trà Sữa Mây', slug: 'may' } } }
    live = { status: 200, body: { kind: 'KITCHEN', waiting: [order('a', 'NEW')], preparing: [order('b', 'PREPARING')], done: [], pausedUntil: null, serverTime: new Date().toISOString() } }
    await renderSuspended(DisplayPage)
    await tick()
    const tv = await screen.findByTestId('kitchen-tv')
    expect(tv.textContent).toContain('Trà Sữa Mây')
    await waitFor(() => expect(within(screen.getByTestId('tv-lane-waiting')).getByTestId('tv-ticket-A00000')).toBeTruthy())
    expect(within(tv).queryAllByRole('button')).toHaveLength(0)
  })

  it('shows the menu, the tables and the QR for a menu link', async () => {
    info = { status: 200, body: { kind: 'MENU', store: { name: 'Trà Sữa Mây', slug: 'may' } } }
    live = { status: 200, body: { kind: 'MENU', tables: [{ id: 'o1', tableName: 'Bàn 02', dailyNumber: 3, status: 'READY', cupsDone: 2, cupsTotal: 2 }, { id: 'o2', tableName: 'Bàn 05', dailyNumber: 1, status: 'PREPARING', cupsDone: 1, cupsTotal: 3 }], isAcceptingOrders: true, pausedUntil: null, serverTime: new Date().toISOString() } }
    await renderSuspended(DisplayPage)
    await tick()
    const board = await screen.findByTestId('menu-tv')
    await waitFor(() => expect(screen.getByTestId('menu-tv-category-tea').textContent).toContain('Trà sữa trân châu'))
    expect(screen.getByTestId('menu-tv-category-tea').textContent).toContain('35k')
    expect(board.querySelector('[data-sold-out]')?.textContent).toContain('Trà dâu')
    expect(screen.getByTestId('menu-tv-table-3').textContent).toContain('Đang mang ra')
    expect(screen.getByTestId('menu-tv-table-1').textContent).toContain('Đang làm · 1/3')
    await waitFor(() => expect(screen.getByTestId('menu-tv-qr')).toBeTruthy())
    expect(within(board).queryAllByRole('button')).toHaveLength(0)
  })

  it('tells the TV when its link was revoked', async () => {
    info = { status: 200, body: { kind: 'KITCHEN', store: { name: 'Trà Sữa Mây', slug: 'may' } } }
    live = { status: 404, body: { code: 'NOT_FOUND', message: 'Không tìm thấy' } }
    await renderSuspended(DisplayPage)
    await tick()
    expect((await screen.findByTestId('display-unavailable')).textContent).toContain('Link TV này không còn dùng được')
  })
})
