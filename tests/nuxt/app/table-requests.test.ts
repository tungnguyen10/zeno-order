import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it, vi } from 'vitest'
import AppTableRequests from '~/components/app/TableRequests.vue'
import type { TableRequestNotice } from '#shared/types/orders'

const now = Date.parse('2026-12-21T10:10:00Z')
const request = (over: Partial<TableRequestNotice> = {}): TableRequestNotice => ({
  id: 'r1', orderId: 'o1', publicCode: 'ABC123', dailyNumber: 7, tableName: 'Bàn 05', kind: 'CALL_STAFF', at: '2026-12-21T10:07:00Z', ...over,
})

describe('AppTableRequests', () => {
  it('lists each table request with its order number and age, and resolves it', async () => {
    const onResolve = vi.fn()
    await renderSuspended(AppTableRequests, {
      props: { requests: [request(), request({ id: 'r2', kind: 'BILL', tableName: 'Bàn 08', at: '2026-12-21T10:09:40Z' })], now, onResolve },
    })
    expect(screen.getByTestId('table-request-CALL_STAFF').textContent).toContain('Bàn 05 gọi nhân viên')
    expect(screen.getByTestId('table-request-CALL_STAFF').textContent).toContain('0007')
    expect(screen.getByTestId('table-request-CALL_STAFF').textContent).toContain('3 phút trước')
    expect(screen.getByTestId('table-request-BILL').textContent).toContain('Bàn 08 xin thanh toán')
    expect(screen.getByTestId('table-request-BILL').textContent).toContain('vừa xong')
    await fireEvent.click(screen.getByRole('button', { name: 'Xong: Bàn 08 xin thanh toán' }))
    expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2' }))
  })

  it('offers "Thu tiền" only when the table asks for the bill', async () => {
    const onCollect = vi.fn()
    await renderSuspended(AppTableRequests, { props: { requests: [request(), request({ id: 'r2', kind: 'BILL', tableName: 'Bàn 08' })], now, onCollect } })
    expect(screen.getAllByTestId('table-request-collect')).toHaveLength(1)
    await fireEvent.click(screen.getByRole('button', { name: 'Thu tiền Bàn 08' }))
    expect(onCollect).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2', orderId: 'o1' }))
  })

  it('renders nothing without requests', async () => {
    const { container } = await renderSuspended(AppTableRequests, { props: { requests: [], now } })
    expect(container.querySelector('[data-testid="table-requests"]')).toBeNull()
  })
})
