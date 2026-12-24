import { describe, expect, it } from 'vitest'
import { ORDER_STATUSES, type FulfillmentType, type OrderStatus, type PaymentMethod } from '#shared/enums'
import type { PublicOrderStep } from '#shared/types/order'
import { formatClock, stepTitle, trackingHeadline, trackingSteps } from '../../../app/utils/order-tracking'

const at = (minute: number) => `2026-12-18T03:${String(minute).padStart(2, '0')}:00.000Z`

function view(status: OrderStatus, over: {
  fulfillmentType?: FulfillmentType
  paymentMethod?: PaymentMethod
  timeline?: PublicOrderStep[]
  cupsDone?: number
  cupsTotal?: number
} = {}) {
  return {
    status,
    fulfillmentType: over.fulfillmentType ?? 'PICKUP',
    paymentMethod: over.paymentMethod ?? 'PAY_ON_RECEIPT',
    timeline: over.timeline ?? [],
    createdAt: at(0),
    cupsDone: over.cupsDone ?? 0,
    cupsTotal: over.cupsTotal ?? 1,
  }
}

const summary = (steps: ReturnType<typeof trackingSteps>) => steps.map(step => [step.status, step.state, step.at])

describe('trackingSteps', () => {
  it('marks steps before the current one done, with the time each was reached', () => {
    const steps = trackingSteps(view('PREPARING', { timeline: [{ status: 'NEW', at: at(0) }, { status: 'PREPARING', at: at(4) }] }))
    expect(summary(steps)).toEqual([
      ['NEW', 'done', at(0)],
      ['PREPARING', 'current', at(4)],
      ['READY', 'todo', null],
      ['COMPLETED', 'todo', null],
    ])
    expect(steps.map(step => step.hint)).toEqual([null, 'Món của bạn đang được pha chế', null, null])
  })

  it('treats a skipped step as done without a time (NEW → READY)', () => {
    const steps = trackingSteps(view('READY', { fulfillmentType: 'DINE_IN', timeline: [{ status: 'NEW', at: at(0) }, { status: 'READY', at: at(9) }] }))
    expect(summary(steps)).toEqual([
      ['NEW', 'done', at(0)],
      ['PREPARING', 'done', null],
      ['READY', 'current', at(9)],
      ['COMPLETED', 'todo', null],
    ])
  })

  it('falls back to the order time for the first step of an order without events', () => {
    expect(trackingSteps(view('NEW'))[0]).toMatchObject({ status: 'NEW', state: 'current', at: at(0) })
  })

  it('adds the delivery step only for delivery orders', () => {
    expect(trackingSteps(view('DELIVERING', { fulfillmentType: 'DELIVERY' })).map(step => step.status))
      .toEqual(['NEW', 'PREPARING', 'READY', 'DELIVERING', 'COMPLETED'])
    expect(trackingSteps(view('NEW', { fulfillmentType: 'DINE_IN' })).map(step => step.status)).not.toContain('DELIVERING')
  })

  it('starts bank-transfer orders with the payment step', () => {
    const waiting = trackingSteps(view('AWAITING_PAYMENT', { paymentMethod: 'BANK_QR' }))
    expect(summary(waiting).slice(0, 2)).toEqual([['AWAITING_PAYMENT', 'current', at(0)], ['NEW', 'todo', null]])

    const paid = trackingSteps(view('NEW', { paymentMethod: 'BANK_QR', timeline: [{ status: 'AWAITING_PAYMENT', at: at(0) }, { status: 'NEW', at: at(2) }] }))
    expect(summary(paid).slice(0, 2)).toEqual([['AWAITING_PAYMENT', 'done', at(0)], ['NEW', 'current', at(2)]])
  })

  it('shows every step done when the order is completed', () => {
    expect(trackingSteps(view('COMPLETED', { fulfillmentType: 'DELIVERY' })).every(step => step.state === 'done')).toBe(true)
  })

  it('keeps the steps a cancelled order reached and ends with the cancellation', () => {
    const steps = trackingSteps(view('CANCELLED', {
      timeline: [{ status: 'NEW', at: at(0) }, { status: 'PREPARING', at: at(3) }, { status: 'CANCELLED', at: at(5) }],
    }))
    expect(summary(steps)).toEqual([
      ['NEW', 'done', at(0)],
      ['PREPARING', 'done', at(3)],
      ['CANCELLED', 'cancelled', at(5)],
    ])
  })

  it('a cancelled order without events still shows when it was placed', () => {
    expect(summary(trackingSteps(view('CANCELLED')))).toEqual([['NEW', 'done', at(0)], ['CANCELLED', 'cancelled', null]])
  })

  it('counts cups on the preparing step when the order has more than one', () => {
    const preparing = trackingSteps(view('PREPARING', { cupsDone: 2, cupsTotal: 3 })).find(step => step.state === 'current')
    expect(preparing?.hint).toBe('Đã xong 2/3 ly')
  })
})

describe('stepTitle', () => {
  it.each([
    ['READY', 'PICKUP', 'Sẵn sàng lấy món'],
    ['READY', 'DINE_IN', 'Món đã xong'],
    ['COMPLETED', 'PICKUP', 'Đã nhận món'],
    ['COMPLETED', 'DINE_IN', 'Đã phục vụ'],
    ['COMPLETED', 'DELIVERY', 'Đã giao'],
  ] as const)('%s (%s) → %s', (status, type, title) => {
    expect(stepTitle(status, type)).toBe(title)
  })
})

describe('trackingHeadline', () => {
  it('uses the customer status label and a tone per status', () => {
    expect(trackingHeadline(view('NEW'))).toMatchObject({ title: 'Đã gửi quán', tone: 'active' })
    expect(trackingHeadline(view('AWAITING_PAYMENT', { paymentMethod: 'BANK_QR' }))).toMatchObject({ title: 'Chờ thanh toán', tone: 'warning' })
    expect(trackingHeadline(view('READY'))).toMatchObject({ title: 'Sẵn sàng, mời bạn lấy món', hint: 'Mời bạn ra quầy nhận món', tone: 'success' })
    expect(trackingHeadline(view('CANCELLED'))).toMatchObject({ tone: 'error', hint: null })
  })

  it('has a title and an icon for every status', () => {
    for (const status of ORDER_STATUSES) {
      const headline = trackingHeadline(view(status))
      expect(headline.title).not.toBe('')
      expect(headline.icon).toMatch(/^i-lucide-/)
    }
  })
})

describe('formatClock', () => {
  it('shows hours and minutes in Vietnam time', () => {
    expect(formatClock('2026-12-18T02:05:00.000Z')).toBe('09:05')
    expect(formatClock('2026-12-18T16:59:00.000Z')).toBe('23:59')
  })
})
