import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor, within } from '@testing-library/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TableBillResponse } from '#shared/types/orders'
import AppTableBillSheet from '~/components/app/TableBillSheet.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  toast: vi.fn(),
}))
mockNuxtImport('useApi', () => () => mocks.api)
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))

const bill = (over: Partial<TableBillResponse> = {}): TableBillResponse => ({
  tableName: 'Bàn 05',
  orders: [
    { id: 'o1', publicCode: 'AAA111', dailyNumber: 3, status: 'COMPLETED', totalVnd: 60_000, createdAt: '2026-12-22T03:00:00Z', items: [{ name: 'Trà đào', qty: 2, options: ['L'] }] },
    { id: 'o2', publicCode: 'BBB222', dailyNumber: 9, status: 'PREPARING', totalVnd: 35_000, createdAt: '2026-12-22T03:20:00Z', items: [{ name: 'Bạc xỉu', qty: 1, options: [] }] },
  ],
  totalVnd: 95_000,
  ...over,
})

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  mounted.splice(0).forEach(view => view.unmount())
})
type SheetProps = { storeId: string | null, orderId: string | null, onPaid?: (result: unknown) => void, onClose?: () => void }
const render = async (props: SheetProps) => mounted.push(await renderSuspended(AppTableBillSheet, { props }))

beforeEach(() => {
  mocks.api.mockReset()
  mocks.toast.mockReset()
})

describe('AppTableBillSheet', () => {
  it('lists every unpaid order of the table with the total, then collects exactly that bill', async () => {
    mocks.api.mockImplementation((_url: string, opts?: { method?: string }) => Promise.resolve(opts?.method === 'POST' ? { paidCount: 2, totalVnd: 95_000 } : bill()))
    const onPaid = vi.fn()
    const onClose = vi.fn()
    await render({ storeId: 's1', orderId: 'o2', onPaid, onClose })
    const list = await screen.findByTestId('table-bill')
    expect(within(list).getByTestId('table-bill-AAA111').textContent).toContain('2× Trà đào (L)')
    expect(within(list).getByTestId('table-bill-BBB222').textContent).toContain('0009')
    expect(screen.getByTestId('table-bill-total').textContent).toBe('95.000đ')
    expect(mocks.api).toHaveBeenCalledWith('/api/stores/s1/orders/o2/table-bill')

    await fireEvent.click(screen.getByTestId('table-bill-collect'))
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith({ paidCount: 2, totalVnd: 95_000 }))
    expect(mocks.api).toHaveBeenCalledWith('/api/stores/s1/orders/o2/table-bill', { method: 'POST', body: { orderIds: ['o1', 'o2'], expectedTotalVnd: 95_000 } })
    expect(onClose).toHaveBeenCalled()
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'success', title: 'Đã thu 95.000đ' }))
  })

  it('reloads the bill instead of collecting when the table changed meanwhile', async () => {
    let gets = 0
    mocks.api.mockImplementation((_url: string, opts?: { method?: string }) => {
      if (opts?.method === 'POST') return Promise.reject({ data: { code: 'STATUS_CONFLICT', message: 'changed' } })
      gets++
      return Promise.resolve(gets === 1 ? bill() : bill({ orders: bill().orders.slice(0, 1), totalVnd: 60_000 }))
    })
    const onPaid = vi.fn()
    await render({ storeId: 's1', orderId: 'o2', onPaid })
    await fireEvent.click(await screen.findByTestId('table-bill-collect'))
    await waitFor(() => expect(screen.getByTestId('table-bill-total').textContent).toBe('60.000đ'))
    expect(onPaid).not.toHaveBeenCalled()
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning', title: 'Bàn vừa có thay đổi' }))
  })

  it('says so when nothing is left to collect', async () => {
    mocks.api.mockResolvedValue(bill({ orders: [], totalVnd: 0 }))
    await render({ storeId: 's1', orderId: 'o2' })
    expect(await screen.findByTestId('table-bill-empty')).toBeTruthy()
    expect(screen.queryByTestId('table-bill-collect')).toBeNull()
  })
})
