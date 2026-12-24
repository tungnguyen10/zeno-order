import { describe, expect, it } from 'vitest'
import { buildCupLabels } from '#shared/cup-labels'
import { buildKitchenTicket, type TicketOrder } from '#shared/kitchen-ticket'
import { cupLabelsHtml, ticketHtml } from '../../../app/utils/print-ticket'

const order = (over: Partial<TicketOrder> = {}): TicketOrder => ({
  publicCode: 'A1B2C3',
  fulfillmentType: 'PICKUP',
  createdAt: '2026-11-18T05:00:00Z',
  items: [{ name: 'Trà sữa', qty: 2, options: ['Size L'], note: 'ít đá' }],
  ...over,
})

describe('ticketHtml', () => {
  it('renders code, place, items, options and note', () => {
    const html = ticketHtml(buildKitchenTicket(order()))
    expect(html).toContain('#A1B2C3')
    expect(html).toContain('Mang đi')
    expect(html).toContain('2×')
    expect(html).toContain('Trà sữa')
    expect(html).toContain('Size L')
    expect(html).toContain('* ít đá')
  })

  it('sets the page size to the requested paper width', () => {
    expect(ticketHtml(buildKitchenTicket(order()))).toContain('size: 80mm auto')
    expect(ticketHtml(buildKitchenTicket(order()), 58)).toContain('size: 58mm auto')
    expect(ticketHtml(buildKitchenTicket(order()), 58)).toContain('width: 50mm')
  })

  it('escapes HTML in customer-controlled fields', () => {
    const html = ticketHtml(buildKitchenTicket(order({
      items: [{ name: '<script>alert(1)</script>', qty: 1, options: [] }],
      customerName: 'A & B',
    })))
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('A &amp; B')
  })

  it('omits the meta block when there is no customer info', () => {
    const html = ticketHtml(buildKitchenTicket(order()))
    expect(html).not.toContain('class="meta"')
  })
})

describe('cupLabelsHtml', () => {
  const labels = buildCupLabels({
    orderNumber: 'Q7-261216-0042',
    dailyNumber: 42,
    fulfillmentType: 'DINE_IN',
    tableName: 'Bàn 5',
    createdAt: '2026-12-16T03:05:00Z',
    items: [
      { id: 'a', position: 0, qty: 2, name: 'Trà đào <cam>', options: ['Ít đá'], note: null },
      { id: 'b', position: 1, qty: 1, name: 'Bạc xỉu', options: [], note: null },
    ],
  })

  it('renders one block per cup, keeping Vietnamese, with a page break between labels only', () => {
    const html = cupLabelsHtml(labels, 58)
    expect(html.match(/<section class="label"/g)).toHaveLength(3)
    expect(html).toContain('size: 58mm auto')
    expect(html).toContain('.label:last-child { break-after: auto;')
    expect(html).toContain('Bạc xỉu')
    expect(html).toContain('0042-3 · 3/3')
    expect(html).toContain('Bàn 5 · 10:05')
    expect(html).toContain('Q7-261216-0042')
    expect(html).toContain('Trà đào &lt;cam&gt;')
    expect(html).not.toContain('In lại')
  })

  it('marks reprinted labels', () => {
    const reprinted = buildCupLabels({ orderNumber: 'Q7-261216-0042', dailyNumber: 42, fulfillmentType: 'PICKUP', createdAt: '2026-12-16T03:05:00Z', items: [{ id: 'a', position: 0, qty: 1, name: 'Trà', options: [], note: null }] }, { reprintedAt: '2026-12-16T03:55:00Z' })
    expect(cupLabelsHtml(reprinted)).toContain('<div class="reprint">In lại 10:55</div>')
  })
})
