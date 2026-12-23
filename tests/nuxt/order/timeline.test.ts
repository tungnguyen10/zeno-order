import { renderSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import OrderTimeline from '~/components/order/Timeline.vue'
import OrderTrackingHero from '~/components/order/TrackingHero.vue'
import { trackingHeadline, trackingSteps } from '~/utils/order-tracking'

type View = Parameters<typeof trackingSteps>[0]

const preparing: View = {
  status: 'PREPARING',
  fulfillmentType: 'PICKUP',
  paymentMethod: 'PAY_ON_RECEIPT',
  createdAt: '2026-12-18T02:00:00.000Z',
  timeline: [{ status: 'NEW', at: '2026-12-18T02:00:00.000Z' }, { status: 'PREPARING', at: '2026-12-18T02:04:00.000Z' }],
  cupsDone: 2,
  cupsTotal: 3,
}

async function timeline(view: View) {
  return renderSuspended(OrderTimeline, { props: { steps: trackingSteps(view), cupsDone: view.cupsDone, cupsTotal: view.cupsTotal } })
}

describe('OrderTimeline', () => {
  it('lists each step with its state and the time it was reached', async () => {
    const { container } = await timeline(preparing)
    const rows = [...container.querySelectorAll('li')].map(li => [
      li.getAttribute('data-state'),
      li.querySelector('p')?.textContent?.trim(),
      li.querySelector('time')?.textContent ?? null,
    ])
    expect(rows).toEqual([
      ['done', 'Đã gửi quán, đã xong', '09:00'],
      ['current', 'Đang làm món, đang diễn ra', '09:04'],
      ['todo', 'Sẵn sàng lấy món, chưa tới', null],
      ['todo', 'Đã nhận món, chưa tới', null],
    ])
    expect(container.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-18T02:00:00.000Z')
  })

  it('marks the current step for assistive tech and shows how many cups are done', async () => {
    const { container } = await timeline(preparing)
    const current = container.querySelector('[aria-current="step"]')
    expect(current?.textContent).toContain('Đã xong 2/3 ly')
    const cups = current?.querySelector('[data-testid="cup-progress"]')
    expect(cups?.getAttribute('aria-hidden')).toBe('true')
    expect(cups?.children).toHaveLength(3)
  })

  it('skips the cup row for a single cup', async () => {
    const { container } = await timeline({ ...preparing, cupsDone: 0, cupsTotal: 1 })
    expect(container.querySelector('[data-testid="cup-progress"]')).toBeNull()
  })

  it('ends a cancelled order with the cancellation', async () => {
    const { container } = await timeline({ ...preparing, status: 'CANCELLED', timeline: [...preparing.timeline, { status: 'CANCELLED', at: '2026-12-18T02:06:00.000Z' }] })
    const last = container.querySelector('li:last-child')
    expect(last?.getAttribute('data-state')).toBe('cancelled')
    expect(last?.textContent).toContain('Đơn đã hủy')
    expect(last?.textContent).toContain('09:06')
    expect(container.querySelector('[aria-current]')).toBeNull()
  })
})

describe('OrderTrackingHero', () => {
  it('shows the status, the hint and one bar segment per step', async () => {
    const { getByTestId } = await renderSuspended(OrderTrackingHero, { props: { headline: trackingHeadline(preparing), steps: trackingSteps(preparing) } })
    expect(getByTestId('order-status').textContent).toBe('Quán đang làm món')
    expect(getByTestId('order-status-hint').textContent?.trim()).toBe('Đã xong 2/3 ly')
    const segments = [...getByTestId('tracking-bar').children].map(segment => segment.getAttribute('data-state'))
    expect(segments).toEqual(['done', 'current', 'todo', 'todo'])
  })

  it('drops the progress bar for a cancelled order', async () => {
    const cancelled = { ...preparing, status: 'CANCELLED' as const }
    const { getByTestId, queryByTestId } = await renderSuspended(OrderTrackingHero, { props: { headline: trackingHeadline(cancelled), steps: trackingSteps(cancelled) } })
    expect(getByTestId('order-status').textContent).toBe('Quán đã hủy đơn')
    expect(queryByTestId('tracking-bar')).toBeNull()
  })
})
