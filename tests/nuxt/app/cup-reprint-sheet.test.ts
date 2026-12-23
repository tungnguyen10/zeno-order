import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor, within } from '@testing-library/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardOrder } from '#shared/types/orders'
import CupReprintSheet from '~/components/app/CupReprintSheet.vue'
import { readPrinted } from '~/utils/auto-print'
import { withCups } from '../../support/board-fixtures'

const mocks = vi.hoisted(() => ({ printLabels: vi.fn(), toast: vi.fn() }))
mockNuxtImport('usePrinter', () => () => ({ printLabels: mocks.printLabels, method: { value: 'browser' }, connection: { value: null } }))
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))

// "2× Trà đào, 1× Bạc xỉu": cups 1–2 and 3.
const order: BoardOrder = withCups({
  id: 'o1', publicCode: 'K7M2PQ', orderNumber: 'Q7-261217-0042', dailyNumber: 42, status: 'READY', fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: null, customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 15_000,
  createdAt: new Date().toISOString(),
  items: [
    { id: 'i1', name: 'Trà đào', qty: 2, options: ['Ít đá'], note: null, unitPriceVnd: 5000, lineTotalVnd: 10_000 },
    { id: 'i2', name: 'Bạc xỉu', qty: 1, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 5000 },
  ],
})

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  mounted.splice(0).forEach(view => view.unmount())
})

async function open() {
  const view = await renderSuspended(CupReprintSheet, { props: { open: true, order } })
  mounted.push(view)
  const sheet = await screen.findByTestId('reprint-sheet')
  return { view, sheet }
}
const confirm = () => screen.getByRole('button', { name: /^(In \d+ tem|Chọn tem để in lại)$/ }) as HTMLButtonElement
const printedCups = () => mocks.printLabels.mock.calls.map(([, opts]) => (opts as { cupNos: number[] }).cupNos)

beforeEach(() => {
  localStorage.clear()
  mocks.printLabels.mockReset().mockResolvedValue(true)
  mocks.toast.mockReset()
})

describe('CupReprintSheet', () => {
  it('reprints every label in one tap, marked as a reprint, and closes', async () => {
    const { view, sheet } = await open()
    await fireEvent.click(within(sheet).getByRole('button', { name: 'In lại tất cả 3 tem' }))
    await waitFor(() => expect(mocks.printLabels).toHaveBeenCalledTimes(1))
    expect(printedCups()).toEqual([[1, 2, 3]])
    expect((mocks.printLabels.mock.calls[0]![1] as { reprintedAt: string }).reprintedAt).toMatch(/^\d{4}-/)
    await waitFor(() => expect(view.emitted()['update:open']).toEqual([[false]]))
    // A reprint never joins the anti-double-print list.
    expect(readPrinted()).toEqual({})
  })

  it('starts with nothing chosen: the confirm button is off', async () => {
    await open()
    expect(confirm().disabled).toBe(true)
    expect(confirm().textContent?.trim()).toBe('Chọn tem để in lại')
  })

  it('chooses a whole dish, shows a partly chosen dish as mixed, and counts the labels on the button', async () => {
    const { sheet } = await open()
    const peach = within(sheet).getByRole('checkbox', { name: /Trà đào · Ít đá · 2 tem/ })
    await fireEvent.click(peach)
    expect(peach.getAttribute('aria-checked')).toBe('true')
    expect(within(sheet).getByRole('checkbox', { name: '0042-1' }).getAttribute('aria-checked')).toBe('true')
    expect(confirm().textContent?.trim()).toBe('In 2 tem')

    await fireEvent.click(within(sheet).getByRole('checkbox', { name: '0042-2' }))
    expect(peach.getAttribute('aria-checked')).toBe('mixed')
    expect(confirm().textContent?.trim()).toBe('In 1 tem')

    await fireEvent.click(peach)
    await fireEvent.click(peach)
    expect(peach.getAttribute('aria-checked')).toBe('false')
    expect(confirm().disabled).toBe(true)
  })

  it('reprints just the torn cup', async () => {
    const { sheet } = await open()
    await fireEvent.click(within(sheet).getByRole('checkbox', { name: '0042-3' }))
    await fireEvent.click(confirm())
    await waitFor(() => expect(printedCups()).toEqual([[3]]))
  })

  it('keeps the sheet open and warns when printing fails, so staff can try again', async () => {
    mocks.printLabels.mockResolvedValue(false)
    const { view, sheet } = await open()
    await fireEvent.click(within(sheet).getByRole('checkbox', { name: '0042-1' }))
    await fireEvent.click(confirm())
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Chưa in được tem, kiểm tra máy in' })))
    expect(view.emitted()['update:open']).toBeUndefined()
    expect(within(sheet).getByRole('checkbox', { name: '0042-1' }).getAttribute('aria-checked')).toBe('true')
  })
})
